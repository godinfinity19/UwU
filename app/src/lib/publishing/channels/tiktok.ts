import 'server-only';

import type { MessageKey } from '@/lib/messages';
import { postTikTokClip, readTikTokCreator, sendTikTokDraft, tiktokLink, tiktokProgress, type TikTokCreator, type TikTokPostFields } from '@/lib/tiktok/posting';

import { markExpired, type ReachableAccount } from '../accounts';
import { withHashtags } from '../options/compose';
import type { TikTokPrivacy } from '../options/limits';
import { tiktokOptionsSchema } from '../options/schema';
import type { TikTokOptions } from '../options/types';
import { platformErrorKey, platformLogLine, type PlatformResult } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, keptUnder, ONCE_A_MINUTE_MS, openClip, refused, restedFor, unread } from './shared';
import type { AdvanceStep, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a TikTok post (ADR-118), or a draft in the creator's inbox (ADR-126) ──
 *
 * Direct Post (`lib/tiktok/posting.ts`). TikTok asks a post to be checked against the creator's settings as they are
 * when it is posted, so they are read again here, right before the post: the visibility chosen must be one the
 * account offers, the clip no longer than it may post, and an interaction the creator turned off in TikTok stays off.
 * A draft goes with the file alone and is checked for its length only: the creator writes the post in TikTok. TikTok's
 * API schedules nothing, so either one for later is held by the control plane and sent at its time. Its status is
 * asked about once a minute, inside TikTok's pace for it; a draft is written up as one once TikTok has put it in the
 * creator's inbox, and TikTok says no more about it after that.
 */

/** What is posted: the person's choice, with every interaction the creator turned off in TikTok kept off. */
function postFields(options: TikTokOptions, privacy: TikTokPrivacy, words: string, creator: TikTokCreator): TikTokPostFields {
  return {
    caption: words,
    privacy,
    allowComments: options.allowComments && !creator.commentDisabled,
    allowDuet: options.allowDuet && !creator.duetDisabled,
    allowStitch: options.allowStitch && !creator.stitchDisabled,
    coverAtMs: options.coverAtMs,
    brandContent: options.brandContent,
    brandOrganic: options.brandOrganic,
    aiLabel: options.aiLabel,
  };
}

/**
 * A TikTok account's settings as they are now, for the publish window when it opens and for a post right before it
 * is sent; our word for why not, the platform's in the server's log, and an expired sign-in marks the account. TikTok
 * also answers here when the account may not post right now (too many posts, too many people posting through the app).
 */
export async function creatorSettings(orgId: string, account: ReachableAccount): Promise<TikTokCreator | MessageKey> {
  const creator = await readTikTokCreator(account.token);
  if (creator.ok) return creator.value;
  if (creator.error.kind === 'expired') await markExpired(orgId, account.id, creator.error.detail);
  else console.error(`[publishing] a TikTok account's settings could not be read: ${platformLogLine(creator.error)}`);
  return platformErrorKey(creator.error);
}

/** The creator's settings as they are now, or why the clip may not go: the account unread, or the clip longer than it may post. */
async function creatorFor({ orgId, account, clip }: SendStep): Promise<TikTokCreator | MessageKey> {
  const creator = await creatorSettings(orgId, account);
  if (typeof creator === 'string') return creator;
  const { maxSeconds } = creator;
  return clip.seconds !== null && maxSeconds !== null && clip.seconds > maxSeconds ? 'pub.err.tooLong' : creator;
}

/** What a send to TikTok comes to, a post's or a draft's: refused in our words, or processing under the id to follow it by. */
async function settledSend({ orgId, account, settle }: SendStep, sent: PlatformResult<{ readonly publishId: string }>): Promise<PublishOutcome> {
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  return settle('processing', null, { container_id: sent.value.publishId });
}

/** The clip posted, once the creator's settings as they are now allow what was chosen. */
async function post(step: SendStep, options: TikTokOptions, words: string): Promise<PublishOutcome> {
  const { account, clip, settle } = step;
  const { privacy } = options;
  // the schema lets a post go without a visibility only as a draft; anything else is a request that does not read
  if (privacy === null) return settle('failed', 'pub.err.noOptions');
  const creator = await creatorFor(step);
  if (typeof creator === 'string') return settle('failed', creator);
  if (!creator.privacyOptions.includes(privacy)) return settle('failed', 'pub.err.privacyMismatch');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  return settledSend(step, await postTikTokClip({ token: account.token, fields: postFields(options, privacy, words, creator), clip: bytes }));
}

/** The clip sent to the creator's inbox as a draft, once it is no longer than the account may post. */
async function sendDraft(step: SendStep): Promise<PublishOutcome> {
  const { account, clip, settle } = step;
  const creator = await creatorFor(step);
  if (typeof creator === 'string') return settle('failed', creator);
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  return settledSend(step, await sendTikTokDraft({ token: account.token, clip: bytes }));
}

const prepared = (options: TikTokOptions, words: string): Prepared => ({
  words,
  keep: { tiktok: options },
  send: (step) => (options.draft ? sendDraft(step) : post(step, options, words)),
});

/**
 * A post TikTok is processing: written up with its link once it is up, failed with TikTok's reason in the server's
 * log. A draft is written up as one once it is in the creator's inbox; a creator who posts it within the minute is
 * read as published.
 */
async function advancePost({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const publishId = item.container_id;
  if (!publishId) return;
  const progress = await tiktokProgress(publishId, account.token);
  if (!progress.ok) return unread(orgId, account, progress.error, `post ${publishId} could not be read from TikTok`);
  const { state, postId, reason } = progress.value;
  if (state === 'published') {
    await settlePublication(orgId, item.id, {
      status: 'published',
      ...(postId ? { external_id: postId } : {}),
      // a post seen by its owner alone has no public id, and so no link
      permalink: tiktokLink(account.handle, postId),
      published_at: iso(now),
    });
  } else if (state === 'inbox') {
    // the creator finishes the post in the app; TikTok tells the app nothing more about it (ISSUES W-122)
    await settlePublication(orgId, item.id, { status: 'draft', error: null });
  } else if (state === 'failed') {
    // TikTok's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] TikTok did not publish post ${publishId}: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  }
}

export const tiktokChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery) => {
    const options = delivery.tiktok;
    if (!options) return 'pub.err.noOptions';
    // a draft goes with no words: the creator writes them in TikTok
    return prepared(options, options.draft ? '' : withHashtags(options.caption, options.hashtags));
  },
  restore: (kept, words) => {
    const options = keptUnder(kept, 'tiktok', tiktokOptionsSchema);
    return options ? prepared(options, words) : null;
  },
  readyToAsk: (item, now) => item.container_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advancePost,
};

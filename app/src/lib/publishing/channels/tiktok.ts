import 'server-only';

import type { MessageKey } from '@/lib/messages';
import { postTikTokClip, readTikTokCreator, tiktokLink, tiktokProgress, type TikTokCreator, type TikTokPostFields } from '@/lib/tiktok/posting';

import { markExpired, type ReachableAccount } from '../accounts';
import { withHashtags } from '../options/compose';
import { tiktokOptionsSchema } from '../options/schema';
import type { TikTokOptions } from '../options/types';
import { platformErrorKey, platformLogLine } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, keptUnder, ONCE_A_MINUTE_MS, openClip, refused, restedFor, unread } from './shared';
import type { AdvanceStep, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a TikTok post (ADR-118) ────────────────────────────────────────
 *
 * Direct Post (`lib/tiktok/posting.ts`). TikTok asks a post to be checked against the creator's settings as they are
 * when it is posted, so they are read again here, right before the post: the visibility chosen must be one the
 * account offers, the clip no longer than it may post, and an interaction the creator turned off in TikTok stays off.
 * TikTok's API schedules nothing, so a post for later is held by the control plane and sent at its time. Its status
 * is asked about once a minute, inside TikTok's pace for it.
 */

/** What is posted: the person's choice, with every interaction the creator turned off in TikTok kept off. */
function postFields(options: TikTokOptions, words: string, creator: TikTokCreator): TikTokPostFields {
  return {
    caption: words,
    privacy: options.privacy,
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

/** The clip posted, once the creator's settings as they are now allow what was chosen. */
async function post({ orgId, account, clip, settle }: SendStep, options: TikTokOptions, words: string): Promise<PublishOutcome> {
  const creator = await creatorSettings(orgId, account);
  if (typeof creator === 'string') return settle('failed', creator);
  if (!creator.privacyOptions.includes(options.privacy)) return settle('failed', 'pub.err.privacyMismatch');
  const { maxSeconds } = creator;
  if (clip.seconds !== null && maxSeconds !== null && clip.seconds > maxSeconds) return settle('failed', 'pub.err.tooLong');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const posted = await postTikTokClip({ token: account.token, fields: postFields(options, words, creator), clip: bytes });
  if (!posted.ok) return refused(orgId, account, posted.error, settle);
  return settle('processing', null, { container_id: posted.value.publishId });
}

const prepared = (options: TikTokOptions, words: string): Prepared => ({
  words,
  keep: { tiktok: options },
  send: (step) => post(step, options, words),
});

/** A post TikTok is processing: written up with its link once it is up, failed with TikTok's reason in the server's log. */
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
    return prepared(options, withHashtags(options.caption, options.hashtags));
  },
  restore: (kept, words) => {
    const options = keptUnder(kept, 'tiktok', tiktokOptionsSchema);
    return options ? prepared(options, words) : null;
  },
  readyToAsk: (item, now) => item.container_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advancePost,
};

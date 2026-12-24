import 'server-only';

import { createXPost, uploadXMedia, xLink, xMediaState, type XPostFields } from '@/lib/x/posting';

import type { ReachableAccount } from '../accounts';
import { withHashtags } from '../options/compose';
import { X_POST } from '../options/limits';
import { xOptionsSchema } from '../options/schema';
import type { XOptions } from '../options/types';
import { settlePublication } from '../publications';
import { takeXPost } from '../x-allowance';

import { iso, keptUnder, ONCE_A_MINUTE_MS, openClip, refused, refusedFile, refusedInProcessing, restedFor, settler, unread } from './shared';
import type { AdvanceStep, Prepared, PublishingChannel, PublishOutcome, SendStep, Settle } from './types';

/**
 * ── A clip as a post on X (ADR-120) ──────────────────────────────────────────
 *
 * The clip uploaded as a video (`lib/x/posting.ts`), then the post made with its words once X has processed it. A
 * video X has ready as its upload ends is posted at once; one X is still processing waits on its row (the media's id
 * as `container_id`) and is posted when it is ready, with the words and the options the row kept. A post is made
 * once: before X is asked for it, the row leaves `processing`, so no later ask can make it again whatever happens to
 * the answer. X bills each post to the installation, so each takes its place in our own counts first
 * (`x-allowance.ts`). X's API schedules nothing: a post for later is held by the control plane. Its media is asked
 * about once a minute.
 */

/** Whether a clip's length is one X takes from most accounts; a length the run did not report is left for X to judge. */
const fitsX = (seconds: number | null): boolean => seconds === null || seconds <= X_POST.secondsMax;

const fieldsOf = (options: XOptions, words: string): XPostFields => ({
  text: words,
  replySettings: options.replySettings,
  aiLabel: options.aiLabel,
  partnership: options.partnership,
});

/**
 * The post made with a processed video: published with its address, or failed with X's words in the server's log. The
 * one place X is asked for what it bills: a post our own limits have no place for is never asked of it.
 */
async function makePost(orgId: string, account: ReachableAccount, mediaId: string, fields: XPostFields, settle: Settle, now: number): Promise<PublishOutcome> {
  const over = await takeXPost({ orgId, accountId: account.id, text: fields.text });
  if (over) return settle('failed', over);
  const made = await createXPost({ token: account.token, mediaId, fields });
  if (!made.ok) return refused(orgId, account, made.error, settle);
  const { postId } = made.value;
  return settle('published', null, { external_id: postId, permalink: xLink(account.handle, postId), published_at: iso(now) });
}

/** The clip uploaded, then posted at once, or left on its row while X processes it. */
async function post({ orgId, account, clip, settle }: SendStep, options: XOptions, words: string): Promise<PublishOutcome> {
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const uploaded = await uploadXMedia({ token: account.token, clip: bytes });
  if (!uploaded.ok) return refused(orgId, account, uploaded.error, settle);
  const { mediaId, media } = uploaded.value;
  if (media.state === 'failed') return refusedFile(account, `X did not process media ${mediaId}: ${media.reason}`, settle);
  if (media.state === 'processing') return settle('processing', null, { container_id: mediaId });
  return makePost(orgId, account, mediaId, fieldsOf(options, words), settle, Date.now());
}

const prepared = (options: XOptions, words: string): Prepared => ({
  words,
  keep: { x: options },
  send: (step) => post(step, options, words),
});

/** A video X is processing: posted once it is ready, with the words and options its row kept; failed once X refuses it. */
async function advanceMedia({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const mediaId = item.container_id;
  if (!mediaId) return;
  const media = await xMediaState({ token: account.token, mediaId });
  if (!media.ok) return unread(orgId, account, media.error, `media ${mediaId} could not be read from X`);
  if (media.value.state === 'processing') return;
  if (media.value.state === 'failed') {
    await refusedInProcessing({ orgId, account, item }, `X did not process media ${mediaId}: ${media.value.reason}`);
    return;
  }
  const settle = settler(orgId, item.id, account.id);
  const options = keptUnder(item.options, 'x', xOptionsSchema);
  if (!options) {
    await settle('failed', 'pub.err.noOptions');
    return;
  }
  // made once: the row leaves `processing` first, so no later ask posts it again; a row that did not move sends nothing
  if (await settlePublication(orgId, item.id, { status: 'uploading' })) return;
  await makePost(orgId, account, mediaId, fieldsOf(options, item.caption), settle, now);
}

export const xChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery, clip) => {
    const options = delivery.x;
    if (!options) return 'pub.err.noOptions';
    if (!fitsX(clip.seconds)) return 'pub.err.tooLong';
    return prepared(options, withHashtags(options.text, options.hashtags));
  },
  restore: (kept, words) => {
    const options = keptUnder(kept, 'x', xOptionsSchema);
    return options ? prepared(options, words) : null;
  },
  // only a video X is still processing is asked about: a row posted, or on its way to a post, never is again
  readyToAsk: (item, now) => item.status === 'processing' && item.container_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advanceMedia,
};

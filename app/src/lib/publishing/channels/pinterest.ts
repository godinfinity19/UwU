import 'server-only';

import type { MessageKey } from '@/lib/messages';
import { awaitPinterestMedia, createPin, listPinterestBoards, pinLink, uploadPinterestVideo, type PinFields } from '@/lib/pinterest/posting';

import { markExpired, type ReachableAccount } from '../accounts';
import { withHashtags } from '../options/compose';
import { PINTEREST } from '../options/limits';
import type { PinterestBoard, PinterestOptions } from '../options/types';
import { platformErrorKey, platformLogLine } from '../platform-error';

import { iso, openClip, refused } from './shared';
import type { Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a video Pin (ADR-121) ──────────────────────────────────────────
 *
 * The clip uploaded into Pinterest's bucket (`lib/pinterest/posting.ts`), read until Pinterest has processed it, then
 * pinned on the board chosen for this account, with its cover. A Pin carries its cover in the same request and the
 * cover is never kept (a publication keeps no image, `0023`), so the send waits for the processing itself, a bounded
 * while, and a Pin for later is refused before anything is claimed: nothing is held, and nothing is asked about after.
 */

/** How long a send waits for Pinterest to process a video, asking every few seconds; its guide says seconds. */
const PROCESSING_BUDGET_MS = 120_000;
const PROCESSING_EVERY_MS = 4_000;

/** Whether a clip's length is one Pinterest takes; a length the run did not report is left for Pinterest to judge. */
const fitsPinterest = (seconds: number | null): boolean => seconds === null || (seconds >= PINTEREST.secondsMin && seconds <= PINTEREST.secondsMax);

const fieldsOf = (options: PinterestOptions, words: string, boardId: string): PinFields => ({
  boardId,
  title: options.title,
  description: words,
  link: options.link,
  altText: options.altText,
  aiModified: options.aiModified,
});

/**
 * A Pinterest account's boards, for the publish window as it opens; our word for why not, Pinterest's in the server's
 * log, and an ended sign-in marks the account. An account with no board cannot take a Pin.
 */
export async function boardsOf(orgId: string, account: ReachableAccount): Promise<readonly PinterestBoard[] | MessageKey> {
  const boards = await listPinterestBoards(account.token);
  if (boards.ok) return boards.value.length > 0 ? boards.value : 'pub.err.pinterestNoBoards';
  if (boards.error.kind === 'expired') await markExpired(orgId, account.id, boards.error.detail);
  else console.error(`[publishing] a Pinterest account's boards could not be read: ${platformLogLine(boards.error)}`);
  return platformErrorKey(boards.error);
}

/** The clip uploaded, processed and pinned on this account's board, in one send. */
async function post({ orgId, account, clip, settle }: SendStep, options: PinterestOptions, words: string, cover: Uint8Array): Promise<PublishOutcome> {
  const boardId = options.boards[account.id];
  if (!boardId) return settle('failed', 'pub.err.pinterestBoard');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const uploaded = await uploadPinterestVideo({ token: account.token, clip: bytes });
  if (!uploaded.ok) return refused(orgId, account, uploaded.error, settle);
  const { mediaId } = uploaded.value;
  const media = await awaitPinterestMedia({ token: account.token, mediaId, budgetMs: PROCESSING_BUDGET_MS, everyMs: PROCESSING_EVERY_MS });
  if (!media.ok) return refused(orgId, account, media.error, settle);
  if (media.value !== 'ready') {
    console.error(`[publishing] Pinterest media ${mediaId} was ${media.value === 'failed' ? 'refused in processing' : `still processing after ${PROCESSING_BUDGET_MS / 1000} s`}`);
    return settle('failed', media.value === 'failed' ? 'pub.err.rejected' : 'pub.err.pinterestSlow');
  }
  const made = await createPin({ token: account.token, mediaId, cover, fields: fieldsOf(options, words, boardId) });
  if (!made.ok) return refused(orgId, account, made.error, settle);
  const { pinId } = made.value;
  return settle('published', null, { external_id: pinId, permalink: pinLink(pinId), published_at: iso(Date.now()) });
}

const prepared = (options: PinterestOptions, words: string, cover: Uint8Array): Prepared => ({
  words,
  keep: { pinterest: options },
  send: (step) => post(step, options, words, cover),
});

export const pinterestChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery, clip) => {
    const options = delivery.pinterest;
    if (!options) return 'pub.err.noOptions';
    if (delivery.when.mode === 'schedule') return 'pub.err.pinterestNow';
    const cover = delivery.covers.pinterest;
    if (!cover) return 'pub.err.pinterestCover';
    if (!fitsPinterest(clip.seconds)) return 'pub.err.pinterestLength';
    return prepared(options, withHashtags(options.description, options.hashtags), cover);
  },
  // a Pin for later is refused at `prepare`, so nothing is ever held to be restored or asked about
  restore: () => null,
  readyToAsk: () => false,
  advance: async () => undefined,
};

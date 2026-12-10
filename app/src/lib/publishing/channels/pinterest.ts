import 'server-only';

import type { MessageKey } from '@/lib/messages';
import {
  awaitPinterestMedia,
  createPin,
  listPinterestBoards,
  pinLink,
  readPinterestBoard,
  uploadPinterestVideo,
  type PinFields,
} from '@/lib/pinterest/posting';

import { markExpired, type ReachableAccount } from '../accounts';
import { dropKeptCover, readKeptCover } from '../kept-covers';
import { withHashtags } from '../options/compose';
import { PINTEREST } from '../options/limits';
import { pinterestOptionsSchema } from '../options/schema';
import type { PinterestBoard, PinterestOptions } from '../options/types';
import { platformErrorKey, platformLogLine } from '../platform-error';

import { iso, keptUnder, openClip, refused } from './shared';
import type { Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a video Pin (ADR-121, ADR-156) ─────────────────────────────────
 *
 * The clip uploaded into Pinterest's bucket (`lib/pinterest/posting.ts`), read until Pinterest has processed it, then
 * pinned on the board chosen for this account, with its cover: one send, which waits for the processing itself, a
 * bounded while, so nothing is asked about after.
 *
 * Pinterest's API holds nothing for later (a Pin's request has no time, and nothing says how long an uploaded video
 * waits for its Pin: its API description 5.32.0, read 2026-12-09), so a Pin for later waits here and the whole send
 * runs at its time. Pinterest takes a cover in the Pin's own request and never after, so that cover waits under the
 * publication (`kept-covers.ts`): a held Pin cannot go without it, and it is let go however the send ends.
 *
 * A held Pin's board is asked about before its clip is uploaded (ADR-157): one deleted since the Pin was set would
 * refuse it only after the whole upload.
 *
 * Pinterest asks that a person chooses each Pin to be published (its developer guidelines, read 2026-12-09): the
 * publisher refuses a clip that goes alone before it reaches this channel (`chosen-by-person.ts`).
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

/**
 * Whether a held Pin's board is gone by its time. Only a board Pinterest cannot find stops the Pin: a check that could
 * not be read lets the send go on and meet whatever Pinterest says, so the check spares an upload and never costs a Pin.
 */
async function boardIsGone({ account }: SendStep, options: PinterestOptions): Promise<boolean> {
  const boardId = options.boards[account.id];
  if (!boardId) return false;
  const board = await readPinterestBoard(account.token, boardId);
  if (board.ok) return board.value === 'gone';
  console.error(`[publishing] a held Pin's board could not be read before its upload: ${platformLogLine(board.error)}`);
  return false;
}

/**
 * A held Pin at its time: its board asked about, then pinned with the cover it kept, which is let go however the send
 * ends, unless the Pin was sent back to wait for Pinterest's limit: the cover waits with it (ADR-158).
 */
async function postHeld(step: SendStep, options: PinterestOptions, words: string): Promise<PublishOutcome> {
  const cover = await readKeptCover(step.orgId, step.publicationId);
  if (!cover) {
    console.error(`[publishing] held Pin ${step.publicationId} found no cover kept for it at its time`);
    return step.settle('failed', 'pub.err.pinterestCoverLost');
  }
  let outcome: PublishOutcome | null = null;
  try {
    outcome = (await boardIsGone(step, options)) ? await step.settle('failed', 'pub.err.pinterestBoardGone') : await post(step, options, words, cover);
    return outcome;
  } finally {
    if (outcome?.status !== 'scheduled') await dropKeptCover(step.orgId, step.publicationId);
  }
}

/** A Pin for now: sent with the cover the page made. */
const pinNow = (options: PinterestOptions, words: string, cover: Uint8Array): Prepared => ({
  words,
  keep: { pinterest: options },
  send: (step) => post(step, options, words, cover),
});

/** A Pin the control plane holds, as it is sent at its time: with the cover kept for it. */
const pinHeld = (options: PinterestOptions, words: string): Prepared => ({
  words,
  keep: { pinterest: options },
  send: (step) => postHeld(step, options, words),
});

/** A Pin for later, as it is claimed: held, and its cover kept until its time, since it cannot go without one. */
const pinLater = (options: PinterestOptions, words: string, cover: Uint8Array): Prepared => ({
  ...pinHeld(options, words),
  cover: { bytes: cover, needed: true },
});

export const pinterestChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery, clip) => {
    const options = delivery.pinterest;
    if (!options) return 'pub.err.noOptions';
    const cover = delivery.covers.pinterest;
    if (!cover) return 'pub.err.pinterestCover';
    if (!fitsPinterest(clip.seconds)) return 'pub.err.pinterestLength';
    const words = withHashtags(options.description, options.hashtags);
    return delivery.when.mode === 'schedule' ? pinLater(options, words, cover) : pinNow(options, words, cover);
  },
  restore: (kept, words) => {
    const options = keptUnder(kept, 'pinterest', pinterestOptionsSchema);
    return options ? pinHeld(options, words) : null;
  },
  // a Pin is made in one send, now or at its time: Pinterest holds nothing of ours to be asked about
  readyToAsk: () => false,
  advance: async () => undefined,
};

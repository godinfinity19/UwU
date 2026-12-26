import { isDamage } from '@/lib/takeout/entry-bytes';
import { nextStretch, STRETCH_MAX_BYTES, type ByteSource } from '@/lib/templates/content-repost/source-file';

/**
 * ── Sending a run's own file from the page (ADR-173, YT-4) ───────────────────
 *
 * The file goes in stretches, one after another (`source-file.ts`), through the run's own route
 * (`/api/clips/[run]/source`). Before the first, the run is asked how much came in, so an upload that was cut, or
 * the same file picked again after the page was closed, goes on where it stopped. A stretch the server would not
 * place (409) sends the upload back to what the run says it holds; one that met a full minute (429), a failure of
 * the way there (5xx) or no answer at all is sent again after a growing wait with jitter, as long as `Retry-After`
 * asks at least, up to `MOST_TRIES` in a row. Any other answer ends the upload with its reason.
 *
 * Our server gives a stretch three minutes to come whole. One that was long on its way and did not come through is cut
 * in half, down to `STRETCH_MIN_BYTES`, so a slow connection finishes too; once they come through quickly they grow.
 *
 * The way to the server is handed in (`SourceWay`), so the upload is tested without a network.
 */

/** Why an upload stopped. */
export type UploadStop = 'other-file' | 'no-room' | 'refused' | 'unreachable' | 'stopped' | 'damaged' | 'unreadable';

export type UploadEnd = { readonly ok: true } | { readonly ok: false; readonly stop: UploadStop };

/** How much of a run's file its route says came in: `total` null while none has. */
export type Held = { readonly received: number; readonly total: number | null; readonly complete: boolean };

/** One answer of the run's route: its status, what it said when it said how much came in, and its `Retry-After`. */
export type WayAnswer = { readonly status: number; readonly received?: Held | null; readonly retryAfterSeconds?: number | null };

export type SourceWay = {
  /** how much of the file the run holds; `received` null when it holds none */
  readonly ask: () => Promise<WayAnswer>;
  /** send `bytes`, to sit at `offset` of a file of `total` */
  readonly send: (offset: number, total: number, bytes: Blob) => Promise<WayAnswer>;
};

export const MOST_TRIES = 8;
/** How many times in a row the run may send the upload back to the same place before it is taken as a refusal. */
const MOST_RESYNCS = 3;
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 60_000;
/** A stretch that takes longer than this is as much as its connection brings in the time it has, or more. */
const LONG_ON_ITS_WAY_MS = 60_000;
/** The least a stretch is cut to: a minute's worth at the slowest our server waits for (`app/origin/take-in.ts`). */
const STRETCH_MIN_BYTES = 1024 * 1024;

/** The wait before try `n` (from 1) of the same call: doubling from a second, up to a minute, a fifth of it at random. */
export function waitBefore(n: number, retryAfterSeconds: number | null | undefined, random: () => number = Math.random): number {
  const grown = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (n - 1));
  const jittered = grown * (0.8 + 0.2 * random());
  return Math.max(jittered, (retryAfterSeconds ?? 0) * 1000);
}

/** What may pass by itself: no answer, a full minute, or a failure of the way there; a full disk (507) does not. */
const isPassing = (status: number): boolean => status === 0 || status === 429 || (status >= 500 && status !== 507);

type Options = {
  readonly onProgress?: (received: number, total: number) => void;
  readonly signal?: AbortSignal;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  /** milliseconds on a clock that only goes forward */
  readonly now?: () => number;
};

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A call to the run's route, tried again while what stops it may pass; null when it never got through. */
async function tried(call: () => Promise<WayAnswer>, options: Options): Promise<WayAnswer | null> {
  const sleep = options.sleep ?? realSleep;
  for (let n = 1; n <= MOST_TRIES; n += 1) {
    if (options.signal?.aborted) return null;
    const answer = await call().catch((): WayAnswer => ({ status: 0 }));
    if (!isPassing(answer.status)) return answer;
    if (n < MOST_TRIES) await sleep(waitBefore(n, answer.retryAfterSeconds, options.random));
  }
  return null;
}

/** How much of `file` the run holds, or why it cannot go on: a run that holds part of another file is not this one. */
async function heldOf(file: ByteSource, way: SourceWay, options: Options): Promise<number | UploadStop> {
  const asked = await tried(way.ask, options);
  if (asked === null) return options.signal?.aborted ? 'stopped' : 'unreachable';
  if (asked.status !== 200) return 'refused';
  const held = asked.received ?? null;
  if (held === null || held.total === null) return 0;
  return held.total === file.size ? held.received : 'other-file';
}

/** The piece of `file` to send, or why it cannot be had: a video damaged inside its archive, or a disk that went away. */
const pieceOf = async (file: ByteSource, from: number, to: number): Promise<Blob | UploadStop> => {
  try {
    return await file.slice(from, to);
  } catch (error) {
    return isDamage(error) ? 'damaged' : 'unreadable';
  }
};

/** How much a stretch may carry after one of at most `most` that took `ms`, and came through or did not. */
function mostAfter(most: number, ms: number, cameThrough: boolean): number {
  const isLong = ms > LONG_ON_ITS_WAY_MS;
  if (!cameThrough && isLong) return Math.max(STRETCH_MIN_BYTES, most / 2);
  if (cameThrough && !isLong) return Math.min(STRETCH_MAX_BYTES, most * 2);
  return most;
}

/** Send `file` to its run, from what the run holds already, until the run holds all of it. */
export async function uploadSource(file: ByteSource, way: SourceWay, options: Options = {}): Promise<UploadEnd> {
  const now = options.now ?? ((): number => performance.now());
  let received = await heldOf(file, way, options);
  let resyncs = 0;
  let most = STRETCH_MAX_BYTES;
  while (typeof received === 'number') {
    options.onProgress?.(received, file.size);
    const stretch = nextStretch(file.size, received);
    if (stretch === null) return { ok: true };
    const { offset, length } = stretch;
    // read once: a send that is tried again sends the same bytes, or the first of them, so nothing is unpacked twice
    const piece = await pieceOf(file, offset, offset + length);
    if (typeof piece === 'string') return { ok: false, stop: piece };
    const send = async (): Promise<WayAnswer> => {
      const from = now();
      const answer = await way.send(offset, file.size, piece.slice(0, most)).catch((): WayAnswer => ({ status: 0 }));
      most = mostAfter(most, now() - from, !isPassing(answer.status));
      return answer;
    };
    const sent = await tried(send, options);
    if (sent === null) return { ok: false, stop: options.signal?.aborted ? 'stopped' : 'unreachable' };
    if (sent.status === 409) {
      // the run holds what it holds: go on from there, unless it keeps refusing the same place
      const before = received;
      received = await heldOf(file, way, options);
      resyncs = received === before ? resyncs + 1 : 0;
      if (resyncs >= MOST_RESYNCS) return { ok: false, stop: 'refused' };
    } else if (sent.status === 507) return { ok: false, stop: 'no-room' };
    else if (sent.status !== 200 || !sent.received) return { ok: false, stop: 'refused' };
    else received = sent.received.received;
  }
  return { ok: false, stop: received };
}

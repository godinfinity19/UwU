/**
 * ── Work fanned out with a ceiling (ADR-155, ADR-170) ────────────────────────
 *
 * A Worker lets six connections wait for an answer at a time (Cloudflare's limits page, read 2026-12-09 and again
 * 2026-12-16); a seventh `fetch` waits inside the runtime, where its own time limit is already running. So a request
 * that reaches several services at once does it in lanes: `width` pieces of work under way, the next taken the moment
 * a lane is free, and every answer handed back in the order it was asked for.
 *
 * `work` answers with a result, as every call to a platform here does. One that throws fails the whole call. A width
 * under one is one lane: no piece of work is ever left undone for want of a lane.
 */

/**
 * The width a read fans out at: three. An account's read holds two connections at its most (it asks YouTube two things
 * together), so three lanes fill the six a Worker lets wait. A clip's upload is not a read: `CLIP_UPLOADS_AT_ONCE`.
 */
export const LANE_WIDTH = 3;

/**
 * How many clips one request uploads at a time: one (ADR-170). A clip streams from the engine for as long as it
 * uploads to its platform. The one time a request uploaded three side by side (2026-12-16: a 144 MB clip to a Page, an
 * Instagram account and a YouTube channel), the Worker cut two of its three streams from the engine about ten seconds
 * in, and both of those uploads failed as unreachable while the third went through (BUG-60); every publication before
 * it had gone alone in its request. The publish window sends a request this many accounts.
 */
export const CLIP_UPLOADS_AT_ONCE = 1;
export async function inLanes<T, R>(items: readonly T[], width: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const answers: R[] = [];
  // one iterator for every lane: each takes whatever comes next
  const queue = items.entries();
  const lane = async (): Promise<void> => {
    for (const [index, item] of queue) answers[index] = await work(item, index);
  };
  const lanes = Math.min(Math.max(1, Math.floor(width)), items.length);
  await Promise.all(Array.from({ length: lanes }, lane));
  return answers;
}

/**
 * One lane for work asked for as it comes: each piece begins once the one before it has ended, however it ended, and
 * answers its own asker. For what several parts of a page share: the one video they all read, the one clip a server
 * can hold for them at a time.
 */
export function oneAtATime(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const mine = last.then(work);
    last = mine.catch(() => undefined);
    return mine;
  };
}

/**
 * The answer of the last ask alone, for what a page asks again while an earlier ask is still out: requests sent side
 * by side answer in any order, and an older answer must not stand over a newer one. An ask that another overtook
 * answers null.
 */
export function lastAsked(): <T>(ask: () => Promise<T>) => Promise<T | null> {
  let last = 0;
  return async (ask) => {
    const mine = ++last;
    const answer = await ask();
    return mine === last ? answer : null;
  };
}

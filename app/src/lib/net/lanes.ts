/**
 * ── Work fanned out with a ceiling (ADR-155) ─────────────────────────────────
 *
 * A Worker lets six connections wait for an answer at a time (Cloudflare's limits page, read 2026-12-09); a seventh
 * `fetch` waits inside the runtime, where its own time limit is already running. So a request that reaches several
 * services at once does it in lanes: `width` pieces of work under way, the next taken the moment a lane is free, and
 * every answer handed back in the order it was asked for.
 *
 * `work` answers with a result, as every call to a platform here does. One that throws fails the whole call. A width
 * under one is one lane: no piece of work is ever left undone for want of a lane.
 */

/**
 * The width a fan-out here takes: three. A piece of work holds two connections at its most (an account's read asks
 * YouTube two things together; a clip's send streams from the engine while it uploads to the platform), so three
 * lanes fill the six a Worker lets wait.
 */
export const LANE_WIDTH = 3;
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

/**
 * ── What passes is not judged: the UI gate reads a page at rest ─────────────
 *
 * A title half faded on its way out reads as low contrast, and nobody ever reads it so. On 2026-12-26 one page of 848 was
 * a finding for that: scrolled back to the top, the dashboard's bar lets its title go, and it began to on the second frame
 * after the scroll, just after the gate had found nothing moving. A finding stops a deploy (`W-195`), so a page is found
 * still on several frames in a row before it is read, and a finding is the page's once two looks in a row have seen it.
 */

/** How often in a row a page is found still, a frame apart: what a scroll or a press starts was moving from the second frame on. */
export const REST_LOOKS = 5;

/** How many looks a page gets before what the last one finds is the gate's answer. */
const MOST_LOOKS = 3;

/**
 * Waits until no finite animation runs on any of `looks` looks in a row, a frame apart. In frames and not in
 * milliseconds, because on a loaded machine a frame takes as long as the machine makes it.
 *
 * Runs in the page (`page.evaluate`), so it holds everything it needs.
 *
 * @param {{ looks: number, limitMs: number }} rest
 * @returns {Promise<boolean>} whether the page came to rest within the limit
 */
export function comesToRest({ looks, limitMs }) {
  const isMoving = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
  return new Promise((resolve) => {
    let isOver = false;
    let still = 0;
    const end = (/** @type {boolean} */ isAtRest) => {
      isOver = true;
      clearTimeout(limit);
      resolve(isAtRest);
    };
    const limit = setTimeout(end, limitMs, false);
    const look = () => {
      if (isOver) return;
      still = isMoving() ? 0 : still + 1;
      if (still === looks) end(true);
      else requestAnimationFrame(look);
    };
    look();
  });
}

/**
 * The findings two looks in a row saw. What moved when a look sampled it is gone at the next one, a real defect is not;
 * one that only the second look saw gets a third, since it may be a late defect or the next thing passing. What the last
 * look finds counts as it is: nothing is let off for not holding still.
 *
 * @param {() => Promise<string[]>} look
 * @param {() => Promise<void>} pause between two looks
 * @returns {Promise<string[]>}
 */
export async function standing(look, pause) {
  let found = await look();
  for (let looked = 1; looked < MOST_LOOKS && found.length > 0; looked += 1) {
    await pause();
    const before = found;
    found = await look();
    if (found.every((finding) => before.includes(finding))) break;
  }
  return found;
}

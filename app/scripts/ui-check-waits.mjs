/**
 * ── How long the UI gate waits for a page to answer a press (CL-252) ────────
 *
 * The gate runs beside the server it asks and often beside itself, so its machine is slow, and what a press starts
 * takes frames, each as long as the machine makes it. Judged by time alone, a window that opened right was a finding:
 * on 2026-12-22 focus came into it after 3.9 s on a loaded machine, past the 3 s the gate gave it, and on 2026-12-05
 * two deploys stopped the same way on focus coming back (`CL-163`).
 *
 * So a page has not answered only once both are out: the time a fast one needs, and the frames a slow one does.
 */

/** The time every page gets. */
export const ANSWER_MS = 3_000;
/** The frames every page gets: the 60 the product tries to give focus back in (`GIVE_BACK_FRAMES` in `lib/useDialog.ts`), and 30 for a window to open or close. */
export const ANSWER_FRAMES = 90;
/** A page that draws no frame at all still ends the wait. */
export const ANSWER_CEILING_MS = 30_000;
/** How often a slow page is asked, once its time is out, whether its frames are. */
const STEP_MS = 500;

/**
 * Whether the page answered before its time and its frames were both out.
 *
 * @param {object} page
 * @param {(ms: number) => Promise<boolean>} page.holds whether what the press starts comes to hold within `ms`
 * @param {() => Promise<number>} page.frames how many frames the page has drawn
 * @param {() => number} [page.now]
 * @returns {Promise<boolean>}
 */
export async function answered({ holds, frames, now = Date.now }) {
  const began = now();
  const first = await frames();
  for (let wait = ANSWER_MS; !(await holds(wait)); wait = STEP_MS) {
    if ((await frames()) - first >= ANSWER_FRAMES || now() - began >= ANSWER_CEILING_MS) return false;
  }
  return true;
}

/**
 * ── A page measured once more when its first look threw (W-195) ─────────────
 *
 * The UI gate opens about a thousand pages on a runner that is serving them at the same time. A step that stalls
 * there says nothing about the page: on 2026-12-16 one photograph of /terms in Arabic at 390 px outlived
 * Playwright's 30 s (run 49704430131), the page had loaded and passed in the pages group of the same run and on this
 * PC, and still the contrast group failed, the deploy was skipped and a fix waited another hour for production.
 *
 * So a page whose look throws is opened again, once, on a page of its own. What threw the first time is handed to
 * `tried` and printed, never dropped, and a page that throws on both looks still fails the gate.
 */

/** How many looks a page gets before what it threw is the gate's answer. */
export const PAGE_TRIES = 2;

/** The first line of what was thrown: Playwright's call log follows it, and a finding needs none of it. */
export function firstLine(/** @type {unknown} */ error) {
  return String(error).split('\n')[0];
}

/**
 * `measure` on a page from `open`, and once more on a new one if it throws; each page is closed when its look ends.
 *
 * @template {{ close(): Promise<void> }} P
 * @template T
 * @param {() => Promise<P>} open
 * @param {(page: P) => Promise<T>} measure
 * @param {(why: string) => void} tried hears the first line of what a look threw when another look follows it
 * @returns {Promise<T>}
 */
export async function measuredOnceMore(open, measure, tried) {
  for (let look = 1; ; look += 1) {
    const page = await open();
    try {
      return await measure(page);
    } catch (error) {
      if (look >= PAGE_TRIES) throw error;
      tried(firstLine(error));
    } finally {
      await page.close();
    }
  }
}

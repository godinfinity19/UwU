/**
 * ── A request whose answer never came (ISSUES BUG-61, BUG-72) ────────────────
 *
 * A platform that did not answer may have done what it was asked, so it is asked what it holds before anything is
 * written up or sent again. Its answer can lag behind its work, so it is asked after a wait, and again after a longer
 * one, a few times at most: a person is waiting for the send.
 */

/** How long a platform is given before each ask. */
export const ASK_WAITS_MS: readonly number[] = [3_000, 5_000, 10_000];

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The first thing the platform says for certain (`ask` gives null while it says nothing), or null once the waits are over. */
export async function askAfterLoss<T>(ask: () => Promise<T | null>, waitsMs: readonly number[] = ASK_WAITS_MS): Promise<T | null> {
  for (const wait of waitsMs) {
    await pause(wait);
    const said = await ask();
    if (said !== null) return said;
  }
  return null;
}

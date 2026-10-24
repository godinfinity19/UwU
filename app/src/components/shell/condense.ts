/** The bar condenses once the page has scrolled past this… */
export const CONDENSE_PAST = 18;

/**
 * …and opens again only near the top. Condensing takes ten pixels out of the
 * page (64 → 54), so on a page barely taller than the window a single threshold
 * flips it for ever at the bottom: condense, the page shortens, the scroll is
 * clamped under the threshold, open, scroll anchoring adds the ten pixels back,
 * condense (ISSUES BUG-12). The gap between the two thresholds is wider than
 * the height the bar gives back.
 */
export const OPEN_BELOW = 6;

/** Whether the bar is condensed after a scroll to `scrollY`, given whether it was. */
export function condensedAfter(was: boolean, scrollY: number): boolean {
  return was ? scrollY >= OPEN_BELOW : scrollY > CONDENSE_PAST;
}

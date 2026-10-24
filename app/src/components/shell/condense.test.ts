import { describe, expect, it } from 'vitest';

import { CONDENSE_PAST, OPEN_BELOW, condensedAfter } from './condense';

const VIEWPORT = 900;
const OPEN_HEIGHT = 64;
const CONDENSED_HEIGHT = 54;

/**
 * The page the bug lived on: the reader scrolls to the bottom, then the bar
 * and the browser take turns — the bar changes height, the page's length
 * follows, the browser clamps the scroll to the new end, and when the bar
 * grows back above the content, scroll anchoring moves the scroll down by
 * what it grew. Returns the bar's state after each turn.
 */
function settle(rule: (was: boolean, y: number) => boolean, content: number, turns = 24): boolean[] {
  let condensed = false;
  let height = OPEN_HEIGHT;
  let y = content + height - VIEWPORT;
  const states: boolean[] = [];
  for (let i = 0; i < turns; i += 1) {
    condensed = rule(condensed, y);
    const next = condensed ? CONDENSED_HEIGHT : OPEN_HEIGHT;
    if (next > height) y += next - height;
    height = next;
    y = Math.max(0, Math.min(y, content + height - VIEWPORT));
    states.push(condensed);
  }
  return states;
}

const flips = (states: boolean[]): number => states.slice(1).filter((s, i) => s !== states[i]).length;

describe('the dashboard bar condensing (BUG-12)', () => {
  it('a single threshold flips for ever on a page a little taller than the window', () => {
    const oneThreshold = (_was: boolean, y: number): boolean => y > CONDENSE_PAST;
    expect(flips(settle(oneThreshold, VIEWPORT - OPEN_HEIGHT + 23))).toBeGreaterThan(10);
  });

  it('settles at the bottom of every short page', () => {
    for (let extra = 0; extra <= 60; extra += 1) {
      const states = settle(condensedAfter, VIEWPORT - OPEN_HEIGHT + extra);
      expect(flips(states.slice(2)), `a page ${extra}px taller than the window`).toBe(0);
    }
  });

  it('condenses past the threshold and opens only near the top', () => {
    expect(condensedAfter(false, CONDENSE_PAST)).toBe(false);
    expect(condensedAfter(false, CONDENSE_PAST + 1)).toBe(true);
    expect(condensedAfter(true, OPEN_BELOW)).toBe(true);
    expect(condensedAfter(true, OPEN_BELOW - 1)).toBe(false);
  });

  it('keeps a gap wider than the height the bar gives back', () => {
    expect(CONDENSE_PAST - OPEN_BELOW).toBeGreaterThan(OPEN_HEIGHT - CONDENSED_HEIGHT);
  });
});

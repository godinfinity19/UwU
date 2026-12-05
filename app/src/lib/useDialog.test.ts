import { describe, expect, it } from 'vitest';

import { triesAgain } from './useDialog';

/**
 * Focus goes back to what opened a dialog. A window opened from another (ADR-149) was opened by a button in the
 * window under it, which waits with `visibility: hidden`. Under reduced motion every element carries a 0.01 ms
 * transition (`globals.css`), so when that window comes back its `visibility` reaches the button one level of the tree
 * a frame: measured 2026-12-05, the button took focus on the sixth try. Tried for three frames only, focus gave up and
 * fell to the page (ISSUES `ME-200`).
 */
const at = (frame: number, over: Partial<Parameters<typeof triesAgain>[0]> = {}) =>
  triesAgain({ frame, onOpener: false, connected: true, movedAway: false, ...over });

describe('triesAgain', () => {
  it('keeps trying while the window under the closed one is drawn again, well past the first frames', () => {
    expect(at(6)).toBe(true);
    expect(at(30)).toBe(true);
  });

  it('stops once the opener holds focus', () => {
    expect(at(1, { onOpener: true })).toBe(false);
  });

  it('stops when the opener has left the page', () => {
    expect(at(1, { connected: false })).toBe(false);
  });

  it('stops when the person put focus somewhere else meanwhile, and never takes it back from there', () => {
    expect(at(2, { movedAway: true })).toBe(false);
  });

  it('gives up after sixty frames, a second at sixty a second', () => {
    expect(at(59)).toBe(true);
    expect(at(60)).toBe(false);
  });
});

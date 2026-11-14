import { describe, expect, it } from 'vitest';

import { ALL_NAV, MOBILE_NAV, NAV } from './nav';

/**
 * The navigation's one list, read by the rail, the phone's dock, the palette and the condensed title. The dock is
 * the workspace group: at 390 px five labels fit, and a sixth makes two of them spill out of their buttons (the UI
 * gate's `pages` group found "Workflows" and "Publishing" 3 px too wide on 2026-11-13, ISSUES `ME-100`).
 */

describe('the navigation', () => {
  it('keeps the phone’s dock to five destinations', () => {
    expect(MOBILE_NAV).toBe(NAV[0]?.items);
    expect(MOBILE_NAV.length).toBeLessThanOrEqual(5);
  });

  it('lists every destination once', () => {
    const hrefs = ALL_NAV.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

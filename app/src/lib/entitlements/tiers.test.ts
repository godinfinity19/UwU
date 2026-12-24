import { describe, expect, it } from 'vitest';

import { rankOf, TIER_ORDER, TIER_UNITS } from './tiers';

/** The company's ranks (ADR-185): each tier holds whole units, and a higher tier always holds more than a lower one. */
describe('the tiers', () => {
  it('holds at least one whole unit for every tier, and more for each tier than for the one below it', () => {
    const units = TIER_ORDER.map((tier) => TIER_UNITS[tier]);
    expect(units.every((n) => Number.isSafeInteger(n) && n >= 1)).toBe(true);
    expect(units.every((n, i) => i === 0 || n > (units[i - 1] ?? Number.POSITIVE_INFINITY))).toBe(true);
  });

  it('holds for one medium workflow what three basic ones hold, as in the owner’s own example', () => {
    expect(TIER_UNITS.medium).toBe(3 * TIER_UNITS.basic);
  });

  it('holds the owner’s numbers: 1 unit for a basic workflow, 3 for a medium one and 9 for a high one', () => {
    expect(TIER_UNITS).toEqual({ basic: 1, medium: 3, high: 9 });
  });

  it('ranks a value that is not a tier below every tier', () => {
    expect(rankOf('premium')).toBe(-1);
    expect(TIER_ORDER.map(rankOf)).toEqual([0, 1, 2]);
  });
});

/**
 * The company's ranks for workflows, lowest first (ADR-185). The company decides which tier a workflow belongs to, by
 * how deep and how heavy it is, so a workflow that only watches a mailbox never sits beside one that cuts a video into
 * clips; a package opens the tiers up to its ceiling.
 */
export const TIER_ORDER = ['basic', 'medium', 'high'] as const;
export type TierId = (typeof TIER_ORDER)[number];

/**
 * What a workflow of each tier holds of a package's allowance while it stays installed, however often it runs. A
 * medium workflow holds what three basic ones do, from the owner's own example (two medium workflows or six basic ones
 * for one price). The owner set 1, 3 and 9 on 2026-12-20 as a start, to be set again once each workflow's load on a
 * server is measured; an install keeps the units it was admitted with, so a new number never stops one already running.
 */
export const TIER_UNITS: Readonly<Record<TierId, number>> = { basic: 1, medium: 3, high: 9 };

/** A tier's place in `TIER_ORDER`, or -1 for a value that is not a tier, which no ceiling admits. */
export function rankOf(tier: string): number {
  return (TIER_ORDER as readonly string[]).indexOf(tier);
}

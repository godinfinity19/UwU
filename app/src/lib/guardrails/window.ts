/**
 * The fixed window every limit of ours counts in, wherever its count is kept: an isolate's memory (`rate-limit.ts`) or
 * an organisation's room (`allowance-ledger.ts`). Framework-free, because the room's Durable Object imports it too.
 */

/** A limit for one key: `limit` attempts per `windowMs`, or that many units where an attempt costs more than one. */
export type RateLimitPolicy = { readonly limit: number; readonly windowMs: number }

/** How many attempts (or units) were counted since a window opened, and when it closes. */
export type FixedWindow = { readonly count: number; readonly resetAt: number }

/** `open` with one more attempt in it, or a window that opens with this attempt when there is none or it has closed. */
export function countOne(open: FixedWindow | undefined, windowMs: number, nowMs: number, units = 1): FixedWindow {
  return open && open.resetAt > nowMs ? { count: open.count + units, resetAt: open.resetAt } : { count: units, resetAt: nowMs + windowMs }
}

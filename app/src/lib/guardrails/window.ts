/**
 * The fixed window every limit of ours counts in, wherever its count is kept: an isolate's memory (`rate-limit.ts`) or
 * an organisation's room (`allowance-ledger.ts`). Framework-free, because the room's Durable Object imports it too.
 */

/** A limit for one key: `limit` attempts per `windowMs`. */
export type RateLimitPolicy = { readonly limit: number; readonly windowMs: number }

/** How many attempts were counted since a window opened, and when it closes. */
export type FixedWindow = { readonly count: number; readonly resetAt: number }

/** `open` with one more attempt in it, or a window that opens with this attempt when there is none or it has closed. */
export function countOne(open: FixedWindow | undefined, windowMs: number, nowMs: number): FixedWindow {
  return open && open.resetAt > nowMs ? { count: open.count + 1, resetAt: open.resetAt } : { count: 1, resetAt: nowMs + windowMs }
}

/**
 * Rate limits for the doors anyone can knock on (ISSUES `SEC-6`).
 *
 * Two limits, both must pass:
 *   · this isolate's fixed window (`rateLimit`) — the longer windows the
 *     actions choose, but on Cloudflare Workers memory belongs to one isolate,
 *     so on its own it is no limit at all across the fleet;
 *   · the Workers Rate Limiting binding (`edge-limiter.ts`), shared by every
 *     isolate in a Cloudflare location — one minute, approximate.
 * Off the Worker (local runs, tests) only the first exists.
 */

import { reportServerTrouble } from '@/lib/observability/server'

import type { SharedLimiter } from './edge-limiter'
import { countOne, type FixedWindow, type RateLimitPolicy } from './window'

export type { RateLimitPolicy } from './window'

const buckets = new Map<string, FixedWindow>()

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterMs: number
}

/** This isolate's fixed window for `key`. Counts the attempt, by the units it costs. */
export function rateLimit(key: string, limit: number, windowMs: number, units = 1): RateLimitResult {
  const now = Date.now()
  const bucket = countOne(buckets.get(key), windowMs, now, units)
  buckets.set(key, bucket)
  const allowed = bucket.count <= limit
  return {
    allowed,
    remaining: Math.max(0, limit - bucket.count),
    retryAfterMs: allowed ? 0 : bucket.resetAt - now,
  }
}

/** Tests only: forget every window, so one test's attempts do not count against the next. */
export function _clearRateLimits(): void {
  buckets.clear()
}

/**
 * Whether one more attempt for `key` may go ahead: this isolate's window
 * first, then the location-wide binding when there is one. A binding that
 * throws lets the attempt through — the isolate's limit still held, and a
 * limiter outage must not lock every visitor out of signing in.
 */
export async function withinLimits(key: string, policy: RateLimitPolicy, shared: SharedLimiter | undefined): Promise<boolean> {
  if (!rateLimit(key, policy.limit, policy.windowMs).allowed) return false
  if (!shared) return true
  try {
    return (await shared.limit({ key })).success
  } catch (error) {
    // The key names a person and an address: only the failure is told.
    reportServerTrouble('worker.binding', '[rate-limit] the shared limiter failed; the isolate limit still applied', 'warning', { binding: 'limiter', why: 'broke' }, { cause: error })
    return true
  }
}

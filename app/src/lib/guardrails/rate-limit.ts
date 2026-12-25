/**
 * Rate limits for the doors anyone can knock on (ISSUES `SEC-6`).
 *
 * Two limits, both must pass:
 *   · this process's fixed window (`rateLimit`) — the longer windows the
 *     actions choose, but on Cloudflare Workers memory belongs to one isolate,
 *     so on its own it is no limit at all across the fleet;
 *   · the Workers Rate Limiting binding (`edge-limiter.ts`), shared by every
 *     isolate in a Cloudflare location — one minute, approximate.
 * Off the Worker (local runs, tests) only the first exists.
 *
 * What is kept has a ceiling, in windows and in letters. An isolate dies and
 * forgets; our own server is one process that lives for weeks, and a key holds
 * what somebody typed: kept for good, a few hundred long made-up e-mails would
 * fill the memory of everybody who works on it.
 */

import { createHash } from 'node:crypto'

import { reportServerTrouble } from '@/lib/observability/server'

import type { SharedLimiter } from './edge-limiter'
import { countOne, type FixedWindow, type RateLimitPolicy } from './window'

export type { RateLimitPolicy } from './window'

/** The most windows kept at once: past it the closed ones go, then the ones opened longest ago. */
export const KEPT_WINDOWS_MAX = 10_000
/** How many are left once room was made, so that a crowd pays for the sweep once in a thousand knocks. */
const KEPT_AFTER_A_SWEEP = KEPT_WINDOWS_MAX * 0.9
/** The longest key kept as it was written; a longer one is counted by its digest. */
const KEY_LETTERS_MAX = 250

/** This process's windows by key, in the order they opened: the first is the one opened longest ago. */
const windows = new Map<string, FixedWindow>()

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterMs: number
}

/** The name a key is counted under: itself, or its digest when a caller made it longer than any real one. */
function counted(key: string): string {
  return key.length <= KEY_LETTERS_MAX ? key : createHash('sha256').update(key).digest('base64url')
}

/** Lets windows go until one more fits under the ceiling. */
function makeRoom(now: number): void {
  if (windows.size < KEPT_WINDOWS_MAX) return
  for (const [key, { resetAt }] of windows) if (resetAt <= now) windows.delete(key)
  for (const key of windows.keys()) {
    if (windows.size <= KEPT_AFTER_A_SWEEP) return
    windows.delete(key)
  }
}

/** This process's fixed window for `key`. Counts the attempt, by the units it costs. */
export function rateLimit(key: string, limit: number, windowMs: number, units = 1): RateLimitResult {
  const now = Date.now()
  const name = counted(key)
  const open = windows.get(name)
  const current = countOne(open, windowMs, now, units)
  if (open?.resetAt !== current.resetAt) {
    windows.delete(name) // a window that opens anew is the newest, wherever the closed one stood
    makeRoom(now)
  }
  windows.set(name, current)
  const allowed = current.count <= limit
  return {
    allowed,
    remaining: Math.max(0, limit - current.count),
    retryAfterMs: allowed ? 0 : current.resetAt - now,
  }
}

/** Tests only: forget every window, so one test's attempts do not count against the next. */
export function _clearRateLimits(): void {
  windows.clear()
}

/** Tests only: how much is being kept. */
export function _kept(): { readonly windows: number; readonly longestKey: number } {
  return { windows: windows.size, longestKey: Math.max(0, ...[...windows.keys()].map((key) => key.length)) }
}

/**
 * Whether one more attempt for `key` may go ahead: this process's window
 * first, then the location-wide binding when there is one. A binding that
 * throws lets the attempt through — the process's limit still held, and a
 * limiter outage must not lock every visitor out of signing in.
 */
export async function withinLimits(key: string, policy: RateLimitPolicy, shared: SharedLimiter | undefined): Promise<boolean> {
  if (!rateLimit(key, policy.limit, policy.windowMs).allowed) return false
  if (!shared) return true
  try {
    return (await shared.limit({ key: counted(key) })).success
  } catch (error) {
    // The key names a person and an address: only the failure is told.
    reportServerTrouble('worker.binding', '[rate-limit] the shared limiter failed; the isolate limit still applied', 'warning', { binding: 'limiter', why: 'broke' }, { cause: error })
    return true
  }
}

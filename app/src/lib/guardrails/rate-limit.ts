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
 * fill the memory of everybody who works on it. Each door has a ceiling of its
 * own: past it counts still open are let go, and under one for all of them a
 * caller who makes up names at one door would be forgotten at every other.
 */

import { createHash } from 'node:crypto'

import { reportServerTrouble } from '@/lib/observability/server'

import type { SharedLimiter } from './edge-limiter'
import { countOne, type FixedWindow, type RateLimitPolicy } from './window'

export type { RateLimitPolicy } from './window'

/** Who is counted, and where: the door's own name, a colon, then whoever knocks there. What a caller typed never comes first. */
export type LimitKey = `${string}:${string}`

/** The most windows a door keeps at once: past it the closed ones go, then the ones opened longest ago. */
export const KEPT_WINDOWS_MAX = 10_000
/** How many are left once room was made, so that a crowd pays for the sweep once in a thousand knocks. */
const KEPT_AFTER_A_SWEEP = KEPT_WINDOWS_MAX * 0.9
/** The longest key kept as it was written; a longer one is counted by its digest. */
const KEY_LETTERS_MAX = 250

/** A door's windows by key, in the order they opened: the first is the one opened longest ago. */
type Windows = Map<string, FixedWindow>

/** This process's windows, by the door they were counted at. */
const doors = new Map<string, Windows>()

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterMs: number
}

/** The name a key is counted under: itself, or its digest when a caller made it longer than any real one. */
function counted(key: string): string {
  return key.length <= KEY_LETTERS_MAX ? key : createHash('sha256').update(key).digest('base64url')
}

function windowsAt(door: string): Windows {
  const kept = doors.get(door)
  if (kept) return kept
  const none: Windows = new Map()
  doors.set(door, none)
  return none
}

/** Lets a door's windows go until one more fits under the ceiling. */
function makeRoom(windows: Windows, now: number): void {
  if (windows.size < KEPT_WINDOWS_MAX) return
  for (const [key, { resetAt }] of windows) if (resetAt <= now) windows.delete(key)
  for (const key of windows.keys()) {
    if (windows.size <= KEPT_AFTER_A_SWEEP) return
    windows.delete(key)
  }
}

/** This process's fixed window for `key`. Counts the attempt, by the units it costs. */
export function rateLimit(key: LimitKey, limit: number, windowMs: number, units = 1): RateLimitResult {
  const now = Date.now()
  const windows = windowsAt(key.slice(0, key.indexOf(':')))
  const name = counted(key)
  const open = windows.get(name)
  const current = countOne(open, windowMs, now, units)
  if (open?.resetAt !== current.resetAt) {
    windows.delete(name) // a window that opens anew is the newest, wherever the closed one stood
    makeRoom(windows, now)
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
  doors.clear()
}

/** Tests only: how much is being kept. */
export function _kept(): { readonly windows: number; readonly longestKey: number } {
  const keys = [...doors.values()].flatMap((windows) => [...windows.keys()])
  return { windows: keys.length, longestKey: Math.max(0, ...keys.map((key) => key.length)) }
}

/**
 * Whether one more attempt for `key` may go ahead: this process's window
 * first, then the location-wide binding when there is one. A binding that
 * throws lets the attempt through — the process's limit still held, and a
 * limiter outage must not lock every visitor out of signing in.
 */
export async function withinLimits(key: LimitKey, policy: RateLimitPolicy, shared: SharedLimiter | undefined): Promise<boolean> {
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LimitKey } from './rate-limit'

const told: unknown[][] = []
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }))

const { KEPT_WINDOWS_MAX, _clearRateLimits, _kept, rateLimit, withinLimits } = await import('./rate-limit')

let keys = 0
const freshKey = (): LimitKey => `test:${++keys}`
const policy = { limit: 3, windowMs: 60_000 }

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('rateLimit (this isolate)', () => {
  it('allows the limit, refuses the next, and opens again when the window ends', () => {
    vi.useFakeTimers()
    const key = freshKey()
    expect([1, 2, 3].map(() => rateLimit(key, 3, 1000).allowed)).toEqual([true, true, true])
    expect(rateLimit(key, 3, 1000)).toMatchObject({ allowed: false, remaining: 0 })
    vi.advanceTimersByTime(1000)
    expect(rateLimit(key, 3, 1000).allowed).toBe(true)
  })
})

/*
 * On our own server one process lives for weeks, so what a Worker's isolate forgot by dying stays there for good: a
 * limiter that never lets a window go is a memory anybody can fill from outside.
 */
describe('what the limiter keeps', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    _clearRateLimits()
  })

  it('lets closed windows go, however many people have knocked', () => {
    for (let round = 0; round < 5; round++) {
      for (let who = 0; who < KEPT_WINDOWS_MAX; who++) rateLimit(`crowd:${round}-${who}`, 3, 1000)
      vi.advanceTimersByTime(1000)
    }
    rateLimit('crowd:one more', 3, 1000)
    expect(_kept().windows).toBe(1)
  })

  it('never holds more than its ceiling, even of windows still open, and lets the ones opened first go', () => {
    const first = Array.from({ length: 3 }, () => rateLimit('crowd:the first to knock', 3, 60_000))
    expect(first.at(-1)?.remaining).toBe(0)
    for (let who = 0; who < KEPT_WINDOWS_MAX * 2; who++) {
      rateLimit(`crowd:${who}`, 3, 60_000)
      expect(_kept().windows).toBeLessThanOrEqual(KEPT_WINDOWS_MAX)
    }
    // the newest are still counted
    expect(rateLimit(`crowd:${KEPT_WINDOWS_MAX * 2 - 1}`, 3, 60_000).remaining).toBe(1)
    expect(rateLimit('crowd:the first to knock', 3, 60_000).remaining).toBe(2)
  })

  it('lets no crowd at one door push out whoever was counted at another', () => {
    rateLimit('sign-in mail:198.51.100.7', 1, 60_000)
    for (let who = 0; who < KEPT_WINDOWS_MAX * 2; who++) rateLimit(`run-events:made-up-${who}`, 3, 60_000)
    expect(rateLimit('sign-in mail:198.51.100.7', 1, 60_000).allowed).toBe(false)
  })

  it('counts a window that opened again as a new one, not as the oldest', () => {
    rateLimit('crowd:comes back', 3, 1000)
    for (let who = 0; who < KEPT_WINDOWS_MAX - 2; who++) rateLimit(`crowd:${who}`, 3, 60_000)
    vi.advanceTimersByTime(1000)
    rateLimit('crowd:comes back', 3, 60_000)
    rateLimit('crowd:the last that fits', 3, 60_000)
    rateLimit('crowd:one too many', 3, 60_000)
    expect(rateLimit('crowd:comes back', 3, 60_000).remaining).toBe(1)
  })

  it('holds no text a caller chose the length of, and still tells two such callers apart', () => {
    const typed = `crowd:${'x'.repeat(100_000)}` as const
    const twice = [rateLimit(`${typed}a`, 1, 60_000), rateLimit(`${typed}a`, 1, 60_000)]
    expect(twice.map(({ allowed }) => allowed)).toEqual([true, false])
    expect(rateLimit(`${typed}b`, 1, 60_000).allowed).toBe(true)
    expect(_kept().longestKey).toBeLessThan(300)
  })
})

describe('withinLimits', () => {
  it('off the Worker, is this isolate’s limit alone', async () => {
    const key = freshKey()
    const results = []
    for (let attempt = 0; attempt < 4; attempt++) results.push(await withinLimits(key, policy, undefined))
    expect(results).toEqual([true, true, true, false])
  })

  it('on the Worker, also needs the shared limit to agree', async () => {
    const shared = { limit: vi.fn(async () => ({ success: false })) }
    const key = freshKey()
    expect(await withinLimits(key, policy, shared)).toBe(false)
    expect(shared.limit).toHaveBeenCalledWith({ key })
  })

  it('hands the shared limit no text a caller chose the length of', async () => {
    const shared = { limit: vi.fn(async (_: { key: string }) => ({ success: true })) }
    const typed = `login:${'x'.repeat(100_000)}` as const
    await withinLimits(typed, policy, shared)
    await withinLimits(typed, policy, shared)
    const [first, second] = shared.limit.mock.calls.map(([{ key }]) => key)
    expect(first?.length).toBeLessThan(300)
    expect(second).toBe(first)
  })

  it('does not spend the shared limit once this isolate has refused', async () => {
    const shared = { limit: vi.fn(async () => ({ success: true })) }
    const key = freshKey()
    for (let attempt = 0; attempt < 3; attempt++) await withinLimits(key, policy, shared)
    expect(await withinLimits(key, policy, shared)).toBe(false)
    expect(shared.limit).toHaveBeenCalledTimes(3)
  })

  it('lets the attempt through when the shared limiter fails, and tells what broke without the key', async () => {
    const broke = new Error('unavailable')
    const key = 'login:someone@example.com:198.51.100.7'
    expect(await withinLimits(key, policy, { limit: async () => Promise.reject(broke) })).toBe(true)
    expect(told).toEqual([['worker.binding', expect.not.stringContaining('someone@example.com'), 'warning', { binding: 'limiter', why: 'broke' }, { cause: broke }]])
  })
})

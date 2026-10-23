import { afterEach, describe, expect, it, vi } from 'vitest'

import { rateLimit, withinLimits } from './rate-limit'

let keys = 0
const freshKey = (): string => `test:${++keys}`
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

  it('does not spend the shared limit once this isolate has refused', async () => {
    const shared = { limit: vi.fn(async () => ({ success: true })) }
    const key = freshKey()
    for (let attempt = 0; attempt < 3; attempt++) await withinLimits(key, policy, shared)
    expect(await withinLimits(key, policy, shared)).toBe(false)
    expect(shared.limit).toHaveBeenCalledTimes(3)
  })

  it('lets the attempt through when the shared limiter fails, and logs without the key', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const key = 'login:someone@example.com:198.51.100.7'
    expect(await withinLimits(key, policy, { limit: async () => Promise.reject(new Error('unavailable')) })).toBe(true)
    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls.flat().join(' ')).not.toContain('someone@example.com')
  })
})

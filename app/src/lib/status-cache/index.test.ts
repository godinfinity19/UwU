import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { statusCacheSettings } from '@/lib/env'

const made = vi.hoisted(() => ({ stores: [] as unknown[], tries: 0, refuses: false }))
vi.mock('./redis-store', () => ({
  redisStore: (options: unknown) => {
    made.tries += 1
    if (made.refuses) throw new Error('a store that cannot start')
    made.stores.push(options)
    return { get: async () => ({ state: 'miss' }), put: async () => true, close: () => undefined }
  },
}))

const ORG = '11111111-1111-4111-8111-111111111111'

const set = (url: string | undefined, password: string | undefined = 'a-test-password') => {
  vi.stubEnv('STATUS_CACHE_URL', url)
  vi.stubEnv('REDIS_PASSWORD', password)
}

beforeEach(() => {
  made.stores.length = 0
  made.tries = 0
  made.refuses = false
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  const { closeStatusCache } = await import('./index')
  closeStatusCache()
})

describe('statusCacheSettings', () => {
  it('reads the address from one setting and the password from another', () => {
    set('redis://uwu@redis:6379')
    expect(statusCacheSettings()).toEqual({ host: 'redis', port: 6379, username: 'uwu', password: 'a-test-password' })
  })

  it.each([
    ['no setting', undefined, 'p'],
    ['no password', 'redis://uwu@redis:6379', ''],
    ['no user', 'redis://redis:6379', 'p'],
    ['no port', 'redis://uwu@redis', 'p'],
    ['another scheme', 'http://uwu@redis:6379', 'p'],
    ['a password in the address', 'redis://uwu:secret@redis:6379', 'p'],
    ['a path', 'redis://uwu@redis:6379/1', 'p'],
    ['nonsense', 'redis', 'p'],
  ])('is null with %s', (_what, url, password) => {
    set(url, password)
    expect(statusCacheSettings()).toBeNull()
  })
})

describe('statusCache', () => {
  it('is none, and no store is made, where nothing is set', async () => {
    set(undefined)
    const { statusCache } = await import('./index')
    expect(await statusCache()).toBeNull()
    expect(made.stores).toEqual([])
  })

  it('is one for the process, with every write of the database moving it', async () => {
    set('redis://uwu@redis:6379')
    const { statusCache } = await import('./index')
    const { toldOfWrite } = await import('./writes')
    const [first, second] = await Promise.all([statusCache(), statusCache()])
    expect(first).toBe(second)
    expect(made.stores).toHaveLength(1)
    first?.report()
    await toldOfWrite('DELETE', new URL(`http://gateway/rest/v1/memberships?org_id=eq.${ORG}`), undefined, async () => null)
    expect(first?.report()).toContain('drops=2')
  })

  it('is none while its store cannot start, tried again as the breaker lets, and there once it can', async () => {
    vi.useFakeTimers()
    set('redis://uwu@redis:6379')
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { statusCache } = await import('./index')
    made.refuses = true
    for (let ask = 0; ask < 5; ask += 1) expect(await statusCache()).toBeNull()
    expect(made.tries).toBe(3)
    expect(told).toHaveBeenCalledWith(expect.stringContaining('did not start'))
    expect(told.mock.calls.join()).not.toMatch(/a-test-password|redis:6379|a store that/)
    made.refuses = false
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await statusCache()).not.toBeNull()
    expect(made.tries).toBe(4)
    told.mockRestore()
  })

  it('counts no failure from before a stop against the next start', async () => {
    set('redis://uwu@redis:6379')
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { statusCache, closeStatusCache } = await import('./index')
    made.refuses = true
    for (let ask = 0; ask < 3; ask += 1) await statusCache()
    made.refuses = false
    closeStatusCache()
    expect(await statusCache()).not.toBeNull()
    told.mockRestore()
  })

  it('says what happened every five minutes, and nothing when nothing did', async () => {
    vi.useFakeTimers()
    set('redis://uwu@redis:6379')
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { statusCache } = await import('./index')
    const cache = await statusCache()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(told).not.toHaveBeenCalled()
    cache?.drop('all')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('drops=1'))
    told.mockRestore()
  })
})

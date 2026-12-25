import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createStatusCache } from '../src/lib/status-cache/cache'
import type { Found, StatusStore } from '../src/lib/status-cache/port'
import { fakeClient, fakeDatabase, type FakeDatabase } from '../src/test/fake-supabase'

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))
vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => fakeClient(state.db, 'admin'),
}))

const { measureSummary, summaryReport } = await import('./summary-timing')

const ORG = '11111111-1111-4111-8111-111111111111'

/** A store in memory on a clock of its own: what it is asked costs what the test says. */
function world({ isDown = false, keeps = true } = {}) {
  const kept = new Map<string, { value: string; lifeMs: number }>()
  let clock = 0
  const store: StatusStore = {
    get: async (key): Promise<Found> => {
      clock += 1
      if (isDown) return { state: 'down' }
      const found = kept.get(key)
      return found ? { state: 'hit', value: found.value } : { state: 'miss' }
    },
    put: async (key, value, lifeMs) => {
      if (keeps) kept.set(key, { value, lifeMs })
      return keeps
    },
    close: vi.fn(),
  }
  const run = () =>
    measureSummary({
      database: fakeClient(state.db, 'admin') as never,
      orgId: ORG,
      rounds: 10,
      now: () => (clock += 1),
      open: async (watched) => {
        const seen = watched(store)
        const cache = createStatusCache({
          store: seen,
          lifeMs: 15_000,
          jitterMs: 0,
          fallbacksAtOnce: 8,
        })
        return { cache, store: seen }
      },
    })
  return { kept, store, run }
}

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.tables.memberships = [{ user_id: 'u-1', org_id: ORG }]
})

describe('measureSummary', () => {
  it('times the summary with no cache, on a hit and on a miss, and says whether the cache earns its place', async () => {
    const lines = await world().run()
    expect(lines[0]).toBe('the summary of 0 runs, 10 rounds (milliseconds)')
    expect(lines.slice(2, 5).map((line) => line.slice(0, 11).trim())).toEqual([
      'cache off',
      'cache hit',
      'cache miss',
    ])
    expect(lines.at(-1)).toMatch(/^the cache (earns|does not earn) its place:/)
  })

  it('ends every key it wrote, and closes its connection', async () => {
    const { kept, store, run } = world()
    await run()
    expect(kept.size).toBeGreaterThan(0)
    for (const [key, { lifeMs }] of kept) {
      expect(key).toContain(`:${ORG}:measure:`)
      expect(lifeMs).toBe(1)
    }
    expect(store.close).toHaveBeenCalledOnce()
  })

  it.each([
    ['the store does not answer', { isDown: true }],
    ['nothing is kept', { keeps: false }],
  ])('measures nothing when %s', async (_what, broken) => {
    const { store, run } = world(broken)
    await expect(run()).rejects.toThrow('the store did not answer as a working one does')
    expect(store.close).toHaveBeenCalledOnce()
  })

  it('measures nothing of a summary that could not be read whole', async () => {
    state.db.failures.workflow_runs = { code: '57014', message: 'canceling statement' }
    await expect(world().run()).rejects.toThrow('part of the summary could not be read')
  })
})

describe('summaryReport', () => {
  const times = (...values: number[]) => values
  const twenty = (value: number, slowest = value) => [
    ...Array<number>(18).fill(value),
    slowest,
    slowest,
  ]
  const verdict = (hit: number, missAtP95: number) =>
    summaryReport({ runs: 3, off: twenty(10), hit: twenty(hit), miss: twenty(10, missAtP95) }).at(
      -1,
    )

  it('prints the middle, the 95th and the slowest of each', () => {
    const lines = summaryReport({
      runs: 3,
      off: times(4, 1, 3, 2),
      hit: times(1),
      miss: twenty(5, 9),
    })
    expect(lines.slice(0, 5)).toEqual([
      'the summary of 3 runs, 4 rounds (milliseconds)',
      '                  p50      p95  slowest',
      'cache off         2.0      4.0      4.0',
      'cache hit         1.0      1.0      1.0',
      'cache miss        5.0      9.0      9.0',
    ])
  })

  it.each([
    ['earns its place at exactly 30 % faster and 20 % dearer', 7, 12, 'the cache earns its place'],
    ['does not when a hit saves less than 30 %', 7.1, 12, 'the cache does not earn its place'],
    ['does not when a miss costs more than 20 %', 7, 12.1, 'the cache does not earn its place'],
  ])('%s', (_what, hit, miss, said) => {
    expect(verdict(hit, miss)).toMatch(new RegExp(`^${said}: `))
  })

  it('says both figures and what each was held to', () => {
    expect(verdict(5, 11)).toBe(
      'the cache earns its place: a hit takes 50.0 % less at p50 (30 % needed), a miss takes 10.0 % more at p95 (20 % allowed)',
    )
  })
})

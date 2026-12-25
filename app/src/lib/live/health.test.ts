import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase'

/**
 * The minute's health check at its boundary (ADR-091 rule 5): every connection
 * is planned in batches of fifty; a batch asks each engine whether it answers,
 * and writes and publishes only what changed, to the connection's own
 * organisation; an unchanged answer is recorded once a quarter of an hour, and
 * the pages are not told. A key never goes to an address that stopped passing
 * the check.
 */

const NOW = Date.UTC(2026, 9, 27, 12, 0, 0)
const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '00000000-0000-0000-0000-000000000001'
const UP = '22222222-2222-4222-8222-222222222222'
const DOWN = '33333333-3333-4333-8333-333333333333'

type Probe = { ok: true; value: { version: null; workflowCount: number } } | { ok: false; error: { kind: 'unreachable'; detail: string } }

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  probes: new Map<string, Probe>(),
  refused: new Set<string>(),
  published: [] as Array<{ orgId: string; topic: string }>,
  probe: null as unknown as ReturnType<typeof vi.fn>,
  told: [] as unknown[][],
}))

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1') }))
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async (url: string) => (state.refused.has(url) ? { ok: false, reason: 'resolvesPrivate' } : { ok: true }),
}))
vi.mock('@/lib/engines', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/engines')>()
  // as the real wiring: only the built engines have an adapter
  return { ...real, engineFor: (engine: string) => (engine === 'n8n' || engine === 'make' ? { probe: state.probe } : undefined) }
})
vi.mock('./publish', () => ({
  publishLive: async (orgId: string, topic: string) => {
    state.published.push({ orgId, topic })
  },
}))

const { checkConnections, HEALTH_BATCH_SIZE, planHealthChecks } = await import('./health')

const connection = (id: string, overrides: Row = {}): Row => ({
  id,
  org_id: ORG,
  engine: 'n8n',
  base_url: `https://${id.slice(0, 4)}.example.com`,
  api_key_ciphertext: `sealed(key-${id.slice(0, 4)})`,
  status: 'connected',
  last_error: null,
  workflow_count: 3,
  last_tested_at: minutesAgo(5),
  ...overrides,
})

const up = (workflowCount = 3): Probe => ({ ok: true, value: { version: null, workflowCount } })
const down: Probe = { ok: false, error: { kind: 'unreachable', detail: 'timeout' } }
const writes = () => queriesBy(state.db, 'admin').filter((q) => q.op !== 'select')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  state.db = fakeDatabase()
  state.probes = new Map()
  state.refused = new Set()
  state.published = []
  state.told = []
  state.probe = vi.fn(async ({ baseUrl }: { baseUrl: string }) => state.probes.get(baseUrl) ?? up())
})

afterEach(() => {
  vi.useRealTimers()
})

describe('planHealthChecks', () => {
  it('plans every connection of every organisation, in batches of fifty', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`)
    state.db.tables.engine_connections = ids.map((id, i) => connection(id, { org_id: i % 2 ? ORG : OTHER_ORG }))

    const batches = await planHealthChecks()

    expect(batches.map((batch) => batch.length)).toEqual([HEALTH_BATCH_SIZE, HEALTH_BATCH_SIZE, 20])
    expect(batches.flat().sort()).toEqual([...ids].sort())
  })
})

describe('checkConnections', () => {
  it('writes and publishes nothing when every engine answers as it did a few minutes ago', async () => {
    state.db.tables.engine_connections = [connection(UP)]

    await expect(checkConnections([UP])).resolves.toEqual([{ id: UP, result: 'unchanged' }])
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('records an unchanged answer once its last record is a quarter of an hour old, and tells no page (W-40)', async () => {
    state.db.tables.engine_connections = [connection(UP, { last_tested_at: minutesAgo(15) })]

    await expect(checkConnections([UP])).resolves.toEqual([{ id: UP, result: 'confirmed' }])

    const [update] = writes()
    expect(update?.values).toEqual({ last_tested_at: new Date(NOW).toISOString() })
    expect(update?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', UP],
      ['api_key_ciphertext', 'eq', 'sealed(key-2222)'],
    ])
    expect(state.published).toEqual([])
  })

  it("records an engine that stopped answering, scoped to its own organisation, and tells that organisation's pages", async () => {
    state.db.tables.engine_connections = [connection(DOWN, { org_id: OTHER_ORG })]
    state.probes.set(connection(DOWN).base_url as string, down)

    await expect(checkConnections([DOWN])).resolves.toEqual([{ id: DOWN, result: 'changed' }])

    const [update] = writes()
    expect(update?.values).toMatchObject({ status: 'error', last_error: '{"kind":"unreachable","detail":"timeout"}' })
    expect(update?.filters).toEqual([
      ['org_id', 'eq', OTHER_ORG],
      ['id', 'eq', DOWN],
      ['api_key_ciphertext', 'eq', 'sealed(key-3333)'],
    ])
    expect(state.published).toEqual([{ orgId: OTHER_ORG, topic: 'connections' }])
    expect(state.told).toEqual([['engine.stopped', expect.stringContaining(DOWN), 'warning', { engine: 'n8n', kind: 'unreachable' }]])
  })

  it('tells of an engine once, when it stops: not again while it is down, nor when only the reason changes', async () => {
    state.db.tables.engine_connections = [connection(DOWN, { status: 'error', last_error: '{"kind":"unauthorized"}' })]
    state.probes.set(connection(DOWN).base_url as string, down)

    await expect(checkConnections([DOWN])).resolves.toEqual([{ id: DOWN, result: 'changed' }])
    expect(state.told).toEqual([])
  })

  it('records an engine that came back, and a changed number of workflows', async () => {
    state.db.tables.engine_connections = [
      connection(DOWN, { status: 'error', last_error: '{"kind":"unreachable","detail":"timeout"}' }),
      connection(UP),
    ]
    state.probes.set(connection(UP).base_url as string, up(7))

    const outcomes = await checkConnections([DOWN, UP])

    expect(outcomes).toEqual([
      { id: DOWN, result: 'changed' },
      { id: UP, result: 'changed' },
    ])
    expect(writes().map((w) => w.values)).toEqual([
      expect.objectContaining({ status: 'connected', last_error: null, workflow_count: 3 }),
      expect.objectContaining({ status: 'connected', workflow_count: 7 }),
    ])
    expect(state.told).toEqual([])
  })

  it('sends no key to an address that no longer passes the network check, and records why', async () => {
    state.db.tables.engine_connections = [connection(UP)]
    state.refused.add(connection(UP).base_url as string)

    await expect(checkConnections([UP])).resolves.toEqual([{ id: UP, result: 'changed' }])
    expect(state.probe).not.toHaveBeenCalled()
    expect(writes().map((w) => w.values)).toEqual([
      expect.objectContaining({ status: 'error', last_error: '{"kind":"refused","reason":"resolvesPrivate"}', workflow_count: 3 }),
    ])
    expect(state.published).toEqual([{ orgId: ORG, topic: 'connections' }])
  })

  it('writes nothing again for an address it already recorded as refused', async () => {
    state.db.tables.engine_connections = [
      connection(UP, { status: 'error', last_error: '{"kind":"refused","reason":"resolvesPrivate"}' }),
    ]
    state.refused.add(connection(UP).base_url as string)

    await expect(checkConnections([UP])).resolves.toEqual([{ id: UP, result: 'unchanged' }])
    expect(writes()).toHaveLength(0)
  })

  it('skips an engine that has no adapter', async () => {
    state.db.tables.engine_connections = [connection(UP, { engine: 'zapier' })]

    await expect(checkConnections([UP])).resolves.toEqual([{ id: UP, result: 'skipped' }])
    expect(state.probe).not.toHaveBeenCalled()
  })

  it.each([
    ['a changed answer', down, minutesAgo(5)],
    ['an unchanged one whose record was due', up(), minutesAgo(15)],
  ])('writes nothing for %s when the key was replaced while the engine was asked', async (_name, answer, tested) => {
    state.db.tables.engine_connections = [connection(DOWN, { last_tested_at: tested })]
    const replaced = { api_key_ciphertext: 'sealed(new-key)', status: 'connected', last_error: null, last_tested_at: tested }
    state.probe.mockImplementation(async () => {
      state.db.tables.engine_connections = [{ ...connection(DOWN), ...replaced }]
      return answer
    })

    await expect(checkConnections([DOWN])).resolves.toEqual([{ id: DOWN, result: 'skipped' }])
    expect(state.db.tables.engine_connections[0]).toMatchObject(replaced)
    expect(state.published).toEqual([])
    expect(state.told).toEqual([])
  })

  it('keeps checking the rest of the batch when one write fails, and tells of the one', async () => {
    state.db.tables.engine_connections = [connection(DOWN), connection(UP)]
    state.probes.set(connection(DOWN).base_url as string, down)
    state.probes.set(connection(UP).base_url as string, up(9))
    const refused = new Error('write refused')
    state.db.beforeWrite = (query) => {
      if (query.filters.some(([column, , value]) => column === 'id' && value === DOWN)) throw refused
    }

    const outcomes = await checkConnections([DOWN, UP])

    expect(outcomes).toEqual([
      { id: DOWN, result: 'failed' },
      { id: UP, result: 'changed' },
    ])
    expect(state.published).toEqual([{ orgId: ORG, topic: 'connections' }])
    expect(state.told).toEqual([['minute.failed', expect.stringContaining(DOWN), 'error', { lane: 'health', op: 'one' }, { cause: refused }]])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createStatusCache, type StatusCache } from '@/lib/status-cache/cache'
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase } from '@/test/fake-supabase'
import { pageFetch } from '@/test/page-fetch'

/**
 * The one read behind every dashboard page. What it promises: it reads only
 * the active organization's rows, through the person's own client, but for the
 * engine connections, which hold sealed keys and so answer the server alone
 * (ADR-204); a table that is not migrated yet reads as empty and is NAMED (so
 * the page can say why), never a crash; any other error is reported, never
 * swallowed; and a row that does not fit the product's shape is counted, not
 * shown half-broken.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }) }))

const { loadWorkspace } = await import('./load')
const { createSupabaseServerClient } = await import('@/lib/supabase/server')

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const T = '2026-10-23T08:00:00.000Z'

const connection = (id: string, orgId: string) => ({
  id,
  org_id: orgId,
  engine: 'n8n',
  label: 'Shop server',
  base_url: 'https://n8n.example.com',
  status: 'connected',
  last_tested_at: T,
  last_error: null,
  api_key_ciphertext: 'v2.k1.sealed-key',
  webhook_secret_ciphertext: 'v2.k1.secret',
  workflow_count: 4,
  created_at: T,
  updated_at: T,
})

let db: FakeDatabase
const load = () => loadWorkspace(fakeClient(db, 'user') as unknown as Parameters<typeof loadWorkspace>[0], ORG)

beforeEach(() => {
  db = fakeDatabase()
  state.db = db
  db.tables.engine_connections = [
    connection('22222222-2222-4222-8222-000000000001', ORG),
    connection('22222222-2222-4222-8222-000000000002', OTHER_ORG),
  ]
  db.tables.memberships = [
    { user_id: 'u-1', org_id: ORG },
    { user_id: 'u-2', org_id: ORG },
    { user_id: 'u-3', org_id: OTHER_ORG },
  ]
})

describe('loadWorkspace', () => {
  it('reads only the active organization, through the person’s own client but for its engines', async () => {
    const { data } = await load()
    expect(data.connections.map((c) => c.orgId)).toEqual([ORG])
    expect(data.memberCount).toBe(2)
    for (const query of db.queries) {
      expect(query.client, query.table).toBe(query.table === 'engine_connections' ? 'admin' : 'user')
      expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG])
    }
  })

  it('asks the database for no sealed key, and for nothing it does not show', async () => {
    await load()
    const [asked] = queriesBy(db, 'admin')
    expect(asked?.columns?.split(',')).toEqual(expect.arrayContaining(['id', 'org_id', 'base_url', 'status']))
    expect(asked?.columns).not.toMatch(/ciphertext|\*|created_by/)
  })

  it('reads a table that is not migrated yet as empty, and names it', async () => {
    db.failures.workflow_installs = { code: '42P01', message: 'relation "public.workflow_installs" does not exist' }
    db.failures.managed_servers = { code: 'PGRST205', message: 'Could not find the table' }
    const res = await load()
    expect(res.degraded.sort()).toEqual(['managed_servers', 'workflow_installs'])
    expect(res.failed).toEqual([])
    expect(res.data.installs).toEqual([])
    expect(res.data.connections).toHaveLength(1)
  })

  it('reports any other failure with its message instead of swallowing it', async () => {
    db.failures.workflow_runs = { code: '57014', message: 'canceling statement due to statement timeout' }
    const res = await load()
    expect(res.failed).toEqual([{ table: 'workflow_runs', message: 'canceling statement due to statement timeout' }])
    expect(res.degraded).toEqual([])
  })

  it.each<[string, 'workflow_installs' | 'workflow_runs', string, boolean, boolean]>([
    ['installs not migrated', 'workflow_installs', '42P01', true, false],
    ['installs failed', 'workflow_installs', '57014', true, false],
    ['runs failed', 'workflow_runs', '57014', false, true],
  ])('says which of the installs and the runs could not be read: %s', async (_how, table, code, installsUnread, runsUnread) => {
    db.failures[table] = { code, message: 'no answer' }
    expect(await load()).toMatchObject({ installsUnread, runsUnread })
  })

  it.each<[string, 'engine_connections' | 'managed_servers', string, boolean, boolean]>([
    ['engines failed', 'engine_connections', '57014', true, false],
    ['servers not migrated', 'managed_servers', '42P01', false, true],
  ])('says which of the engines and the servers could not be read: %s', async (_how, table, code, connectionsUnread, serversUnread) => {
    db.failures[table] = { code, message: 'no answer' }
    expect(await load()).toMatchObject({ connectionsUnread, serversUnread })
  })

  it('counts a row that does not fit instead of showing it', async () => {
    db.tables.engine_connections?.push({ ...connection('22222222-2222-4222-8222-000000000003', ORG), engine: 'ifttt' })
    const res = await load()
    expect(res.dropped).toBe(1)
    expect(res.data.connections).toHaveLength(1)
  })

  it('never carries a ciphertext into the snapshot', async () => {
    const { data } = await load()
    expect(JSON.stringify(data)).not.toContain('v2.k1.')
  })
})

describe('loadWorkspace with a cache', () => {
  const RUN = '33333333-3333-4333-8333-000000000001'
  const run = (status: string, orgId = ORG) => ({
    id: RUN,
    org_id: orgId,
    connection_id: '22222222-2222-4222-8222-000000000001',
    install_id: null,
    engine_run_id: 'e-1',
    engine_workflow_id: 'w-1',
    workflow_name: 'Clips',
    status,
    started_at: T,
    finished_at: null,
    error: null,
    synced_at: T,
    progress: { seq: 1, receivedAt: T, floor: 0.2, stages: [{ id: 'fetch', expected: 10, state: 'running', fraction: 0.5 }] },
    request: null,
  })

  let kept: Map<string, string>
  let cache: StatusCache
  const ask = (role = 'owner') =>
    loadWorkspace(fakeClient(db, 'user') as unknown as Parameters<typeof loadWorkspace>[0], ORG, { role, cache })
  /** The page's answer, once the cache has done with it too: it keeps what was read after the page has it. */
  const through = async (role?: string) => {
    const answer = await ask(role)
    await new Promise((done) => setImmediate(done))
    return answer
  }
  const readsOf = (table: string) => db.queries.filter((query) => query.table === table).length

  beforeEach(() => {
    kept = new Map()
    cache = createStatusCache({
      store: {
        get: async (key) => (kept.has(key) ? { state: 'hit', value: kept.get(key) as string } : { state: 'miss' }),
        put: async (key, value) => Boolean(kept.set(key, value)),
        close: () => undefined,
      },
      lifeMs: 15_000,
      jitterMs: 0,
      fallbacksAtOnce: 8,
    })
    db.tables.workflow_runs = [run('running')]
  })

  it('answers the same from what it kept as from the database, with who is in it still read', async () => {
    const plain = await load()
    const first = await through()
    const second = await through()
    for (const answer of [first, second]) expect({ ...answer, loadedAt: '' }).toEqual({ ...plain, loadedAt: '' })
    expect(second.data.runs[0]?.progress?.stages).toHaveLength(1)
    expect(readsOf('workflow_runs')).toBe(2)
    expect(readsOf('memberships')).toBeGreaterThanOrEqual(3)
  })

  it('tells when the rows it kept were read, not when they were asked for again', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-23T08:00:00.000Z'), toFake: ['Date'] })
    expect((await through()).loadedAt).toBe('2026-10-23T08:00:00.000Z')
    vi.setSystemTime(new Date('2026-10-23T08:00:10.000Z'))
    expect((await through()).loadedAt).toBe('2026-10-23T08:00:00.000Z')
    expect(readsOf('workflow_runs')).toBe(1)
    vi.useRealTimers()
  })

  it('keeps nothing of a read that was not whole', async () => {
    db.failures.workflow_installs = { code: '57014', message: 'canceling statement due to statement timeout' }
    expect((await through()).failed).toHaveLength(1)
    expect(kept.size).toBe(0)
  })

  it('answers the page before the cache asks, after the rows, whether they may be kept', async () => {
    await ask()
    expect(readsOf('memberships')).toBe(1)
    await new Promise((done) => setImmediate(done))
    expect(readsOf('memberships')).toBe(2)
    expect(db.queries.at(-1)?.table).toBe('memberships')
    expect(kept.size).toBe(1)
  })

  it('keeps nothing for someone the organization no longer holds: their read is empty, not the truth', async () => {
    db.tables.memberships = []
    await through()
    expect(kept.size).toBe(0)
  })

  it('reads the database again for a kept value that is not this organization’s', async () => {
    await through()
    const [[key, value]] = [...kept] as [[string, string]]
    kept.set(key, value.replaceAll(ORG, OTHER_ORG))
    expect((await through()).data.runs.map((r) => r.orgId)).toEqual([ORG])
    expect(readsOf('workflow_runs')).toBe(2)
  })

  it.each([
    'not json',
    '{}',
    '{"data":{"connections":[{}],"installs":[],"runs":[],"servers":[]},"dropped":0}',
    '{"data":{"connections":[],"installs":[],"runs":[],"servers":[]},"dropped":0}',
  ])(
    'reads the database again for a kept value of another shape (%s)',
    async (other) => {
      await through()
      for (const key of kept.keys()) kept.set(key, other)
      expect((await through()).data.runs).toHaveLength(1)
      expect(readsOf('workflow_runs')).toBe(2)
    },
  )

  it('says it is shedding only when the store could not help, and never where there is no cache', async () => {
    expect((await load()).isShedding).toBe(false)
    expect((await through()).isShedding).toBe(false)
    expect((await through()).isShedding).toBe(false)
    cache = createStatusCache({
      store: { get: async () => ({ state: 'down' }), put: async () => false, close: () => undefined },
      lifeMs: 15_000,
      jitterMs: 0,
      fallbacksAtOnce: 8,
    })
    const shed = await through()
    expect(shed.isShedding).toBe(true)
    expect(shed.data.runs).toHaveLength(1)
  })

  it('holds no sealed key in what it keeps', async () => {
    await through()
    expect([...kept.values()].join()).not.toMatch(/ciphertext|sealed|v2\.k1/)
  })

  /** The person's real client in a page, where Next answers a request from the identical one the page has sent. */
  describe('inside a page', () => {
    /** Who the database holds in the organization: one put out of it reads its rows as empty, as row security has it. */
    let isMember: boolean
    let counts: number

    /** The database's answers, `counted` run once it has first said how many the organization holds, before any row. */
    function database(counted: () => void): typeof fetch {
      let first: () => void
      const isCounted = new Promise<void>((done) => { first = done })
      return async (input, init) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input)
        if (init?.method === 'HEAD') {
          counts += 1
          const answer = new Response(null, { headers: { 'content-range': `*/${isMember ? 2 : 0}` } })
          if (counts === 1) counted()
          first()
          return answer
        }
        await isCounted
        return Response.json(isMember && pathname === '/rest/v1/workflow_runs' ? [run('running')] : [])
      }
    }

    async function open(counted: () => void) {
      vi.stubGlobal('fetch', pageFetch(database(counted)))
      const { data } = await loadWorkspace(await createSupabaseServerClient(), ORG, { role: 'owner', cache })
      /* the cache asks and keeps behind the page's answer */
      await new Promise((done) => setTimeout(done, 20))
      return data
    }

    beforeEach(() => {
      isMember = true
      counts = 0
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co')
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    })

    it('keeps the rows once the database has said again that their reader is a member', async () => {
      expect((await open(() => undefined)).runs).toHaveLength(1)
      await vi.waitFor(() => expect(kept.size).toBe(1))
      expect(counts).toBe(2)
    })

    it('keeps nothing for one put out of the organization after the page had counted who is in it', async () => {
      expect(await open(() => { isMember = false })).toMatchObject({ memberCount: 2, runs: [] })
      expect(kept.size).toBe(0)
      expect(counts).toBe(2)
    })
  })
})

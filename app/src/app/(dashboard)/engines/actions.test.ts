import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { UrlRefusal } from '@/lib/net/safe-url'
import type { MemberRole } from '@/lib/org/types'
import { isolate } from '@/lib/text'
import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase'
import { serverLog } from '@/test/server-log'
import { leasesTaken, runOnOurServer } from '@/test/start-journal'

/**
 * The engine actions at their boundary: an in-memory Supabase plays the
 * database and records every query with its filters, a fake adapter plays the
 * engine, and every assertion is a promise the actions make — the role is
 * checked before anything happens, a key only goes to the address its
 * connection is saved for, nothing is written that the engine refused, and
 * every write is scoped to the caller's organization.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const CONN = '22222222-2222-4222-8222-222222222222'
const STORED_HOST = 'https://n8n.shop.example.com'

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  hostVerdict: { ok: true } as { ok: true } | { ok: false; reason: UrlRefusal },
  engine: 'n8n' as 'n8n' | 'make',
  /* what was published to the organisation's room, and how many writes had happened by then */
  published: [] as Array<{ orgId: string; topic: string; writesBefore: number }>,
  /* the paths whose rendered pages were thrown away */
  revalidated: [] as string[],
  adapter: {
    resolveBaseUrl: vi.fn(),
    probe: vi.fn(),
    listRuns: vi.fn(),
    findRun: vi.fn(),
    setWorkflowActive: vi.fn(),
    getWorkflow: vi.fn(),
  },
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('@/lib/live/publish', () => ({
  publishLive: async (orgId: string, topic: string) => {
    state.published.push({ orgId, topic, writesBefore: state.db.queries.filter((q) => q.op !== 'select').length })
  },
}))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => state.hostVerdict,
}))
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}))
vi.mock('@/lib/engines', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/engines')>()
  return { ...real, engineFor: () => ({ engine: state.engine, ...state.adapter }) }
})

const { connectEngine, readConnectionLeaving, removeEngineConnection, replaceEngineKey, syncEngineRuns, testEngineConnection } = await import('./actions')
const { setEngineWorkflowActive, viewEngineWorkflow } = await import('./workflow-actions')

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const connection = (overrides: Row = {}): Row => ({
  id: CONN,
  org_id: ORG,
  engine: 'n8n',
  base_url: STORED_HOST,
  api_key_ciphertext: 'sealed(old-key)',
  status: 'connected',
  workflow_count: 3,
  ...overrides,
})

const writes = () => queriesBy(state.db, 'admin').filter((q) => q.op !== 'select')
const accepted = (workflowCount: number) => ({ ok: true, value: { version: null, workflowCount } })

beforeEach(() => {
  _clearRateLimits()
  state.db = fakeDatabase()
  state.db.tables.engine_connections = [connection()]
  state.role = 'owner'
  state.engine = 'n8n'
  state.hostVerdict = { ok: true }
  state.published = []
  state.revalidated = []
  for (const fn of Object.values(state.adapter)) fn.mockReset()
  state.adapter.resolveBaseUrl.mockImplementation((input: string) =>
    /^https?:\/\//.test(input) ? { ok: true, baseUrl: input.replace(/\/+$/, '') } : { ok: false, reason: 'notHttp' },
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('connectEngine', () => {
  const connect = (fields: Partial<Record<'engine' | 'label' | 'base_url' | 'api_key', string>> = {}) =>
    connectEngine(form({ engine: 'n8n', label: 'Second', base_url: 'https://n8n.other.example.com/', api_key: 'key-1', ...fields }))

  it('refuses a role that may not manage engines before any query or engine call', async () => {
    state.role = 'member'
    expect(await connect()).toEqual({ ok: false, key: 'err.forbidden' })
    expect(state.db.queries).toHaveLength(0)
    expect(state.adapter.probe).not.toHaveBeenCalled()
  })

  it('lets the adapter refuse an address, and the network check refuse a host, before the key goes anywhere', async () => {
    expect(await connect({ base_url: 'ftp://files.example.com' })).toEqual({ ok: false, key: 'engine.form.notHttp', params: { name: 'n8n' } })

    state.hostVerdict = { ok: false, reason: 'resolvesPrivate' }
    expect(await connect({ base_url: 'https://inside.example.com' })).toEqual({ ok: false, key: 'url.refused.resolvesPrivate' })
    expect(state.adapter.probe).not.toHaveBeenCalled()
    expect(writes()).toHaveLength(0)
  })

  it('stores nothing for a host that led inside only once it was connected to, and says so in the same words', async () => {
    state.adapter.probe.mockResolvedValue({ ok: false, error: { kind: 'refused', reason: 'resolvesPrivate' } })
    expect(await connect()).toEqual({ ok: false, key: 'url.refused.resolvesPrivate' })
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('refuses an address that already has a working connection without sending the key', async () => {
    expect(await connect({ base_url: STORED_HOST })).toEqual({ ok: false, key: 'engine.form.duplicate' })
    expect(state.adapter.probe).not.toHaveBeenCalled()
    expect(writes()).toHaveLength(0)
  })

  it('gives a FAILING connection at that address the new key, guarded so a working one is never overwritten', async () => {
    state.db.tables.engine_connections = [connection({ status: 'error' })]
    state.adapter.probe.mockResolvedValue(accepted(4))
    expect(await connect({ base_url: STORED_HOST, api_key: 'fixed-key' })).toEqual({ ok: true, key: 'engine.connected', params: { n: 4 } })

    const [update] = writes()
    expect(update?.op).toBe('update')
    expect(update?.values).toMatchObject({ api_key_ciphertext: 'sealed(fixed-key)', status: 'connected' })
    expect(update?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', CONN],
      ['status', 'eq', 'error'],
    ])
  })

  it('stores a new connection in the caller’s organization, the key and a fresh webhook secret sealed', async () => {
    state.adapter.probe.mockResolvedValue(accepted(2))
    expect(await connect()).toEqual({ ok: true, key: 'engine.connected', params: { n: 2 } })
    expect(state.adapter.probe).toHaveBeenCalledWith({ baseUrl: 'https://n8n.other.example.com', apiKey: 'key-1' })

    const [insert] = writes()
    expect(insert?.op).toBe('insert')
    expect(insert?.values).toMatchObject({
      org_id: ORG,
      engine: 'n8n',
      base_url: 'https://n8n.other.example.com',
      label: 'Second',
      api_key_ciphertext: 'sealed(key-1)',
      created_by: 'u-1',
      status: 'connected',
    })
    expect(String((insert?.values as Row).webhook_secret_ciphertext)).toMatch(/^sealed\(.{20,}\)$/)
  })

  it('keeps a connection whose test failed — so it can be repaired — and stores the error, not a sentence', async () => {
    state.adapter.probe.mockResolvedValue({ ok: false, error: { kind: 'forbidden', detail: 'Permission denied' } })
    expect(await connect()).toEqual({ ok: false, key: 'engine.err.forbidden', params: { detail: isolate('Permission denied') } })
    const [insert] = writes()
    expect(insert?.values).toMatchObject({ status: 'error', last_error: '{"kind":"forbidden","detail":"Permission denied"}' })
  })
})

describe('replaceEngineKey', () => {
  const replace = (apiKey = 'new-key', connectionId = CONN) => replaceEngineKey(form({ connection_id: connectionId, api_key: apiKey }))

  it('refuses a role that may not manage engines before it reads, probes or writes anything', async () => {
    for (const role of ['member', 'viewer'] as const) {
      state.role = role
      expect(await replace()).toEqual({ ok: false, key: 'err.forbidden' })
    }
    expect(state.adapter.probe).not.toHaveBeenCalled()
    expect(state.db.queries).toHaveLength(0)
  })

  it('tries the new key on the stored address only, and keeps the old key when the engine refuses it', async () => {
    state.adapter.probe.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })
    expect(await replace('typo-key')).toEqual({ ok: false, key: 'engine.err.unauthorized' })
    expect(state.adapter.probe).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'typo-key' })
    expect(writes()).toHaveLength(0)
  })

  it('stores an accepted key sealed, marks the connection working, and scopes the write to the caller’s organization', async () => {
    state.adapter.probe.mockResolvedValue(accepted(5))
    expect(await replace('  new-key  ')).toEqual({ ok: true, key: 'engine.keyReplaced', params: { n: 5 } })

    const [update] = writes()
    expect(update?.op).toBe('update')
    expect(update?.values).toMatchObject({ api_key_ciphertext: 'sealed(new-key)', status: 'connected', last_error: null, workflow_count: 5 })
    expect(update?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', CONN],
    ])
  })

  it('cannot reach a connection of another organization', async () => {
    state.db.tables.engine_connections = [connection({ org_id: OTHER_ORG })]
    expect(await replace()).toEqual({ ok: false, key: 'err.notFound' })
    expect(state.adapter.probe).not.toHaveBeenCalled()
    expect(writes()).toHaveLength(0)
  })

  it('refuses a malformed request without a query', async () => {
    expect(await replace('k', 'not-a-uuid')).toEqual({ ok: false, key: 'engine.form.invalid' })
    expect(await replace('   ')).toEqual({ ok: false, key: 'engine.form.invalid' })
    expect(state.db.queries).toHaveLength(0)
  })
})

describe('syncEngineRuns', () => {
  const run = (id: string, workflowId: string) => ({
    id,
    workflowId,
    workflowName: `Workflow ${workflowId}`,
    status: 'succeeded',
    startedAt: '2026-10-23T08:00:00.000Z',
    finishedAt: '2026-10-23T08:00:03.000Z',
    error: null,
  })

  it('refuses a viewer', async () => {
    state.role = 'viewer'
    expect(await syncEngineRuns(CONN)).toEqual({ ok: false, key: 'err.forbidden' })
    expect(state.adapter.listRuns).not.toHaveBeenCalled()
  })

  it('upserts each run once, every row carrying this organization and connection, linked to its install', async () => {
    state.role = 'member'
    state.db.tables.workflow_installs = [
      { id: 'install-mine', org_id: ORG, connection_id: CONN, engine_workflow_id: 'wf-1', status: 'active' },
      // its twin, marked removed when the two were settled (0059): read after it, so it would win
      { id: 'install-twin', org_id: ORG, connection_id: CONN, engine_workflow_id: 'wf-1', status: 'removed' },
      { id: 'install-theirs', org_id: OTHER_ORG, connection_id: CONN, engine_workflow_id: 'wf-2', status: 'active' },
    ]
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [run('r-1', 'wf-1'), run('r-2', 'wf-2')] })

    expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 2 } })
    expect(state.adapter.listRuns).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'old-key' }, { limit: 50 })

    const [upsert] = writes()
    expect(upsert?.op).toBe('upsert')
    const rows = upsert?.values as Row[]
    expect(rows.map((r) => [r.org_id, r.connection_id, r.engine_run_id, r.install_id])).toEqual([
      [ORG, CONN, 'r-1', 'install-mine'],
      // another organization's install is never linked, even on the same connection id
      [ORG, CONN, 'r-2', null],
    ])
  })

  it('never takes back a run that has ended, or one that reports for itself, on the engine’s word that it has not ended', async () => {
    const waiting = (id: string) => ({ ...run(id, 'wf-1'), status: 'queued', finishedAt: null })
    state.db.tables.workflow_runs = [
      { org_id: ORG, connection_id: CONN, engine_run_id: 'ended', status: 'failed', finished_at: '2026-10-23T08:00:09.000Z', error: 'encode: ffmpeg-stopped', progress: null },
      { org_id: ORG, connection_id: CONN, engine_run_id: 'reporting', status: 'running', finished_at: null, progress: { seq: 4 } },
      // the same run id on another organization's row settles nothing here
      { org_id: OTHER_ORG, connection_id: CONN, engine_run_id: 'new', status: 'succeeded', finished_at: '2026-10-23T08:00:09.000Z', progress: null },
    ]
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [waiting('ended'), waiting('reporting'), waiting('new')] })

    expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 3 } })
    const rows = writes()[0]?.values as Row[]
    expect(rows.map((r) => r.engine_run_id)).toEqual(['new'])
  })

  it('takes the engine’s word that a run has ended, also for one that reports for itself', async () => {
    state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'reporting', status: 'running', finished_at: null, progress: { seq: 4 } }]
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [{ ...run('reporting', 'wf-1'), status: 'failed', error: 'The run did not report its end in time' }] })

    await syncEngineRuns(CONN)
    const rows = writes()[0]?.values as Row[]
    expect(rows.map((r) => [r.engine_run_id, r.status, r.finished_at])).toEqual([['reporting', 'failed', '2026-10-23T08:00:03.000Z']])
  })

  // n8n ends a cancelled run's execution as an error (the workflow stops there), so its list calls it failed
  it('never calls a run failed that was cancelled here, and still takes every other end', async () => {
    const kept = (id: string, orgId: string, status: string) => ({ org_id: orgId, connection_id: CONN, engine_run_id: id, status, finished_at: '2026-10-23T08:00:09.000Z', progress: { seq: 4 } })
    state.db.tables.workflow_runs = [kept('stopped', ORG, 'cancelled'), kept('broken', ORG, 'failed'), kept('theirs', OTHER_ORG, 'cancelled')]
    const failed = (id: string) => ({ ...run(id, 'wf-1'), status: 'failed' })
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [failed('stopped'), failed('broken'), failed('theirs')] })

    expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 3 } })
    expect((writes()[0]?.values as Row[]).map((r) => r.engine_run_id)).toEqual(['broken', 'theirs'])
  })

  // n8n's list gives no reason for a failure: one kept from the run's own report must survive a press of Sync
  it('never replaces a stored reason by nothing, and clears it for a run that succeeded', async () => {
    const failed = (id: string) => ({ org_id: ORG, connection_id: CONN, engine_run_id: id, status: 'failed', finished_at: '2026-10-23T08:00:09.000Z', error: 'pick: no-moments', progress: { seq: 9 } })
    state.db.tables.workflow_runs = [failed('silent'), failed('redone')]
    state.db.unique = { workflow_runs: ['connection_id', 'engine_run_id'] }
    state.adapter.listRuns.mockResolvedValue({
      ok: true,
      value: [{ ...run('silent', 'wf-1'), status: 'failed' }, run('redone', 'wf-1'), { ...run('new', 'wf-1'), status: 'failed', error: 'encode: ffmpeg-stopped' }],
    })

    await syncEngineRuns(CONN)

    const errorOf = (id: string) => state.db.tables.workflow_runs?.find((r) => r.engine_run_id === id)?.error
    expect([errorOf('silent'), errorOf('redone'), errorOf('new')]).toEqual(['pick: no-moments', null, 'encode: ffmpeg-stopped'])
    // PostgREST writes null into a column that one row of a batch names and another does not: no batch may mix them
    for (const upsert of writes().filter((q) => q.op === 'upsert')) {
      expect(new Set((upsert.values as Row[]).map((r) => 'error' in r)).size).toBe(1)
    }
  })

  // The guard is in the write itself, so a run event that lands between the sync's read and its write wins.
  describe('when a run event lands between the read and the write', () => {
    const unsettled = (id: string, orgId = ORG): Row => ({ org_id: orgId, connection_id: CONN, engine_run_id: id, status: 'queued', finished_at: null, progress: null })
    const waiting = (id: string) => ({ ...run(id, 'wf-1'), status: 'queued', finishedAt: null })
    /** The event, once, just before the sync's first write. */
    const meanwhile = (change: (runs: Row[]) => void): void => {
      let done = false
      state.db.beforeWrite = () => {
        if (done) return
        done = true
        change((state.db.tables.workflow_runs ??= []))
      }
    }
    const ours = (id: string) => state.db.tables.workflow_runs?.find((r) => r.org_id === ORG && r.engine_run_id === id)

    it('never takes a run the event settled back to the engine’s word that it has not ended', async () => {
      state.db.tables.workflow_runs = [unsettled('reported'), unsettled('ended')]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [waiting('reported'), waiting('ended')] })
      meanwhile(() => {
        Object.assign(ours('reported') ?? {}, { status: 'running', progress: { seq: 3 } })
        Object.assign(ours('ended') ?? {}, { status: 'failed', finished_at: '2026-10-23T08:00:09.000Z' })
      })

      expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 2 } })
      expect(ours('reported')).toMatchObject({ status: 'running', progress: { seq: 3 } })
      expect(ours('ended')).toMatchObject({ status: 'failed', finished_at: '2026-10-23T08:00:09.000Z' })
    })

    it('never writes over a run the event stored first', async () => {
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [waiting('new')] })
      meanwhile((runs) => runs.push({ ...unsettled('new'), status: 'running', progress: { seq: 1 } }))

      await syncEngineRuns(CONN)
      expect(state.db.tables.workflow_runs).toEqual([expect.objectContaining({ engine_run_id: 'new', status: 'running', progress: { seq: 1 } })])
    })

    it('still refreshes a run nothing settled, in this organization only', async () => {
      const theirs = unsettled('r-1', OTHER_ORG)
      const untouched = structuredClone(theirs)
      // theirs first: a write that dropped the organization would reach it before ours
      state.db.tables.workflow_runs = [theirs, unsettled('r-1')]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [{ ...waiting('r-1'), status: 'running' }] })

      await syncEngineRuns(CONN)
      expect(ours('r-1')).toMatchObject({ status: 'running', finished_at: null })
      expect(state.db.tables.workflow_runs?.[0]).toEqual(untouched)
    })
  })

  describe('a run kept open that the engine’s list no longer holds (W-264)', () => {
    const kept = (id: string, more: Row = {}): Row => ({
      org_id: ORG, connection_id: CONN, engine_run_id: id, engine_workflow_id: 'wf-1', workflow_name: 'Orders',
      status: 'running', finished_at: null, progress: null, request: null, synced_at: '2026-12-22T01:00:00.000Z', ...more,
    })
    const ours = (id: string) => state.db.tables.workflow_runs?.find((r) => r.org_id === ORG && r.engine_run_id === id)
    const asked = () => state.adapter.findRun.mock.calls.map(([, id]) => id)
    const GONE = { ok: true, value: null }

    it('is asked for by its id and takes the end the engine kept, under the name it had', async () => {
      state.db.tables.workflow_runs = [kept('r-1')]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [run('r-9', 'wf-1')] })
      state.adapter.findRun.mockResolvedValue({ ok: true, value: { ...run('r-1', 'wf-1'), workflowName: null, status: 'failed' } })

      expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 2 } })
      expect(state.adapter.findRun).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'old-key' }, 'r-1')
      expect(ours('r-1')).toMatchObject({ status: 'failed', finished_at: '2026-10-23T08:00:03.000Z', workflow_name: 'Orders' })
    })

    it('leaves our page as it left the engine, of this connection only, when the engine kept nothing of it', async () => {
      const theirs = kept('r-1', { org_id: OTHER_ORG })
      // an engine numbers its runs from 1, so two engines of one organization share ids
      const elsewhere = kept('r-1', { connection_id: '33333333-3333-4333-8333-333333333333' })
      state.db.tables.workflow_runs = [theirs, elsewhere, kept('r-1')]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [] })
      state.adapter.findRun.mockResolvedValue(GONE)

      expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 0 } })
      expect(state.db.tables.workflow_runs).toEqual([theirs, elsewhere])
      expect(state.published.map((p) => p.topic)).toEqual(['runs'])
    })

    it('stays when the sync’s other writes were refused', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      state.db.tables.workflow_runs = [kept('r-1')]
      state.db.failures['workflow_runs:upsert'] = { code: '08006', message: 'connection failure' }
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [run('r-9', 'wf-1')] })
      state.adapter.findRun.mockResolvedValue(GONE)

      expect((await syncEngineRuns(CONN)).ok).toBe(false)
      expect(ours('r-1')).toMatchObject({ status: 'running' })
    })

    it('stays when it was started from here: only its own report, or an end the engine kept, closes it', async () => {
      state.db.tables.workflow_runs = [kept('clips', { request: { video: 'v' } })]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [] })
      state.adapter.findRun.mockResolvedValue(GONE)

      await syncEngineRuns(CONN)
      expect(ours('clips')).toMatchObject({ status: 'running' })
      expect(writes()).toHaveLength(0)
    })

    it('stays when its report landed while the engine was being asked', async () => {
      state.db.tables.workflow_runs = [kept('ended'), kept('reported'), kept('started')]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [] })
      state.adapter.findRun.mockResolvedValue(GONE)
      state.db.beforeWrite = () => {
        Object.assign(ours('ended') ?? {}, { status: 'succeeded', finished_at: '2026-12-22T01:02:00.000Z' })
        Object.assign(ours('reported') ?? {}, { progress: { seq: 1 } })
        Object.assign(ours('started') ?? {}, { request: { video: 'v' } })
      }

      await syncEngineRuns(CONN)
      expect(state.db.tables.workflow_runs?.map((r) => r.engine_run_id)).toEqual(['ended', 'reported', 'started'])
    })

    it('stays as it was when the engine does not answer about it, and the sync still keeps the rest', async () => {
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      state.db.tables.workflow_runs = [kept('r-1'), kept('r-2')]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [run('r-9', 'wf-1')] })
      state.adapter.findRun.mockImplementation(async (_creds, id) => (id === 'r-1' ? { ok: false, error: { kind: 'forbidden', detail: 'execution:read' } } : GONE))

      expect(await syncEngineRuns(CONN)).toEqual({ ok: true, key: 'runs.synced', params: { n: 1 } })
      expect(state.db.tables.workflow_runs?.map((r) => [r.engine_run_id, r.status])).toEqual([['r-1', 'running'], ['r-9', 'succeeded']])
      expect(warned).toHaveBeenCalledWith(expect.stringContaining('forbidden: execution:read'))
    })

    it('is never asked for when the list holds it, when it has ended or when it reports for itself', async () => {
      state.db.tables.workflow_runs = [
        kept('listed'),
        kept('ended', { status: 'failed', finished_at: '2026-12-22T01:00:00.000Z' }),
        // Make gives some ended runs no end time
        kept('no-end-time', { status: 'succeeded' }),
        kept('reporting', { progress: { seq: 2 } }),
        kept('theirs', { org_id: OTHER_ORG }),
        kept('elsewhere', { connection_id: '33333333-3333-4333-8333-333333333333' }),
      ]
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [{ ...run('listed', 'wf-1'), status: 'running', finishedAt: null }] })

      await syncEngineRuns(CONN)
      expect(asked()).toEqual([])
    })

    it('is asked for ten at a time at the most, the one heard of longest ago first', async () => {
      const minute = (n: number) => `2026-10-23T01:${String(n).padStart(2, '0')}:00.000Z`
      state.db.tables.workflow_runs = Array.from({ length: 12 }, (_, i) => kept(`r-${i}`, { synced_at: minute(30 - i) }))
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [] })
      // still at work: heard of now, so the two left over go first next time
      state.adapter.findRun.mockImplementation(async (_creds, id) => ({ ok: true, value: { ...run(id, 'wf-1'), status: 'running', finishedAt: null } }))

      await syncEngineRuns(CONN)
      expect(asked()).toEqual(Array.from({ length: 10 }, (_, i) => `r-${11 - i}`))
      state.adapter.findRun.mockClear()
      await syncEngineRuns(CONN)
      expect(asked().slice(0, 2)).toEqual(['r-1', 'r-0'])
    })

    it('is not looked for, and nothing is written, when the runs kept open cannot be read', async () => {
      state.db.failures['workflow_runs:select'] = { code: '08006', message: 'connection failure' }
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [] })
      expect(await syncEngineRuns(CONN)).toEqual({ ok: false, key: 'err.unexpected' })
      expect(asked()).toEqual([])
      expect(writes()).toHaveLength(0)
    })
  })

  it('writes and announces nothing when every run it read is one it must leave alone', async () => {
    state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'reporting', status: 'running', finished_at: null, progress: { seq: 4 } }]
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [{ ...run('reporting', 'wf-1'), status: 'queued', finishedAt: null }] })

    await syncEngineRuns(CONN)
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('writes nothing when the engine refuses', async () => {
    state.adapter.listRuns.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } })
    expect(await syncEngineRuns(CONN)).toEqual({ ok: false, key: 'engine.err.unreachable', params: { detail: isolate('timeout') } })
    expect(writes()).toHaveLength(0)
  })

  // A database without 0019 answers this read with 42703; any other failed read is the same case.
  it('writes nothing when it could not read the runs it keeps, and says nothing changed', async () => {
    state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'ended', status: 'failed', finished_at: '2026-10-23T08:00:09.000Z', progress: null }]
    state.db.failures['workflow_runs:select'] = { code: '42703', message: 'column workflow_runs.progress does not exist' }
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [{ ...run('ended', 'wf-1'), status: 'queued', finishedAt: null }] })

    expect(await syncEngineRuns(CONN)).toEqual({ ok: false, key: 'err.unexpected' })
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('writes nothing when it could not read the installs, so no run loses its link', async () => {
    state.db.failures['workflow_installs:select'] = { code: '08006', message: 'connection failure' }
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [run('r-1', 'wf-1')] })

    expect(await syncEngineRuns(CONN)).toEqual({ ok: false, key: 'err.unexpected' })
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })
})

describe('setEngineWorkflowActive', () => {
  it('lets a member switch, refuses a viewer, and never passes a path-shaped id to the engine', async () => {
    state.role = 'viewer'
    expect(await setEngineWorkflowActive(CONN, 'abc', true)).toEqual({ ok: false, key: 'err.forbidden' })

    state.role = 'member'
    expect(await setEngineWorkflowActive(CONN, '../users', true)).toEqual({ ok: false, key: 'err.invalid' })
    expect(state.adapter.setWorkflowActive).not.toHaveBeenCalled()

    state.adapter.setWorkflowActive.mockResolvedValue({ ok: true, value: undefined })
    expect(await setEngineWorkflowActive(CONN, 'abc', false)).toEqual({ ok: true, key: 'wf.engine.deactivated' })
    expect(state.adapter.setWorkflowActive).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'old-key' }, 'abc', false)
  })

  it('answers a 403 with how to get a key that may switch, in that engine’s words', async () => {
    state.engine = 'make'
    state.adapter.setWorkflowActive.mockResolvedValue({ ok: false, error: { kind: 'forbidden', detail: 'Permission denied' } })
    expect(await setEngineWorkflowActive(CONN, '42', true)).toEqual({
      ok: false,
      key: 'wf.engine.err.forbidden.make',
      params: { detail: isolate('Permission denied') },
    })
  })

  it('switches under the server’s lease on a server the company runs, and not at all once its handover has begun', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    runOnOurServer(state.db, ORG, CONN)
    state.adapter.setWorkflowActive.mockImplementationOnce(async () => {
      expect(leasesTaken(state.db)).toEqual([{ kind: 'change', outcome: null }])
      return { ok: true, value: undefined }
    })
    expect(await setEngineWorkflowActive(CONN, 'abc', true)).toEqual({ ok: true, key: 'wf.engine.activated' })
    state.adapter.setWorkflowActive.mockResolvedValueOnce({ ok: false, error: { kind: 'forbidden', detail: 'no scope' } })
    expect(await setEngineWorkflowActive(CONN, 'abc', true)).toMatchObject({ ok: false, key: 'wf.engine.err.forbidden.n8n' })
    state.adapter.setWorkflowActive.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'timed out' } })
    expect((await setEngineWorkflowActive(CONN, 'abc', true)).ok).toBe(false)
    expect(leasesTaken(state.db).map((lease) => lease.outcome)).toEqual(['settled', 'settled', 'unknown'])

    state.adapter.setWorkflowActive.mockClear()
    runOnOurServer(state.db, ORG, CONN, 'held')
    expect(await setEngineWorkflowActive(CONN, 'abc', true)).toEqual({ ok: false, key: 'err.handover' })
    expect(state.adapter.setWorkflowActive).not.toHaveBeenCalled()
  })
})

describe('viewEngineWorkflow', () => {
  const shape = { steps: [{ id: '0', name: 'Hook', type: 'Webhook', starts: true, disabled: false }], links: [], truncated: false }

  it('lets every role look — a viewer included — and writes nothing', async () => {
    state.adapter.getWorkflow.mockResolvedValue({ ok: true, value: shape })
    for (const role of ['viewer', 'member', 'admin', 'owner'] as const) {
      state.role = role
      const answer = await viewEngineWorkflow(CONN, 'Xy12')
      expect(answer).toMatchObject({ ok: true, value: { graph: shape } })
      expect(answer.ok && Number.isNaN(Date.parse(answer.value.readAt))).toBe(false)
    }
    expect(state.adapter.getWorkflow).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'old-key' }, 'Xy12')
    expect(state.db.queries.filter((q) => q.op !== 'select')).toHaveLength(0)
  })

  it('never passes a path-shaped id to the engine, and cannot reach another organization’s connection', async () => {
    expect(await viewEngineWorkflow(CONN, '../credentials')).toEqual({ ok: false, key: 'err.invalid' })
    expect(state.db.queries).toHaveLength(0)

    state.db.tables.engine_connections = [connection({ org_id: OTHER_ORG })]
    expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'err.notFound' })
    expect(state.adapter.getWorkflow).not.toHaveBeenCalled()
  })

  it('does not send the key to a stored host that no longer passes the network check', async () => {
    state.hostVerdict = { ok: false, reason: 'resolvesPrivate' }
    expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'url.refused.resolvesPrivate' })
    expect(state.adapter.getWorkflow).not.toHaveBeenCalled()
  })

  it('says a workflow is gone, says which permission a refused key lacks, and passes other errors through', async () => {
    state.adapter.getWorkflow.mockResolvedValueOnce({ ok: false, error: { kind: 'rejected', status: 404, detail: 'Not Found' } })
    expect(await viewEngineWorkflow(CONN, 'gone')).toEqual({ ok: false, key: 'wf.view.gone' })

    state.adapter.getWorkflow.mockResolvedValueOnce({ ok: false, error: { kind: 'forbidden', detail: 'Missing scope' } })
    expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'wf.view.err.forbidden.n8n', params: { detail: isolate('Missing scope') } })

    state.adapter.getWorkflow.mockResolvedValueOnce({ ok: false, error: { kind: 'unauthorized' } })
    expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'engine.err.unauthorized' })
  })

  describe('on a server of the company’s (ADR-080)', () => {
    const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13'
    const server = (overrides: Row = {}): Row => ({ id: SERVER, org_id: ORG, connection_id: CONN, status: 'ready', ...overrides })
    const held = (stage: string): Row => ({ server_id: SERVER, org_id: ORG, stage })

    beforeEach(() => {
      state.adapter.getWorkflow.mockResolvedValue({ ok: true, value: shape })
      state.db.tables.managed_servers = [server()]
    })

    it.each(['managed', 'handover_requested', 'draining', 'sealed', 'customer_setup', 'rebuilding', 'ready_paused'])(
      'keeps the inside closed to every role while it is %s, and asks the engine nothing',
      async (stage) => {
        state.db.tables.ops_allocations = [held(stage)]
        for (const role of ['viewer', 'owner'] as const) {
          state.role = role
          expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'wf.view.closed' })
        }
        expect(state.adapter.getWorkflow).not.toHaveBeenCalled()
      },
    )

    it('is closed before the journal holds the server: every one starts managed', async () => {
      expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'wf.view.closed' })
    })

    it.each(['self_managed', 'restore_approved'])('is its customer’s to read once it is %s', async (stage) => {
      state.db.tables.ops_allocations = [held(stage)]
      expect((await viewEngineWorkflow(CONN, 'Xy12')).ok).toBe(true)
    })

    it.each([
      ['a server that is gone', server({ status: 'retired' })],
      ['another connection’s server', server({ connection_id: '33333333-3333-4333-8333-333333333333' })],
      ['another organization’s server', server({ org_id: OTHER_ORG })],
    ])('says nothing of an engine of their own: %s', async (_, row) => {
      state.db.tables.managed_servers = [row]
      expect((await viewEngineWorkflow(CONN, 'Xy12')).ok).toBe(true)
    })

    it.each(['managed_servers', 'ops_allocations'])('shows nothing when %s cannot be read', async (table) => {
      serverLog()
      state.db.failures[`${table}:select`] = { code: '42501', message: 'permission denied' }
      expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'err.unexpected' })
      expect(state.adapter.getWorkflow).not.toHaveBeenCalled()
    })
  })
})

describe('a stored connection is read by the server alone (ADR-204)', () => {
  const reads = () => state.db.queries.filter((query) => query.table === 'engine_connections' && query.op === 'select')

  it('reads it through the server’s own client, in the caller’s organization, whatever the action', async () => {
    state.adapter.probe.mockResolvedValue(accepted(1))
    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [] })
    state.adapter.getWorkflow.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })

    await connectEngine(form({ engine: 'n8n', label: 'Second', base_url: 'https://n8n.other.example.com', api_key: 'key-1' }))
    await testEngineConnection(CONN)
    await replaceEngineKey(form({ connection_id: CONN, api_key: 'new-key' }))
    await syncEngineRuns(CONN)
    await viewEngineWorkflow(CONN, 'wf-1')

    expect(reads()).toHaveLength(5)
    for (const query of reads()) {
      expect(query.client).toBe('admin')
      expect(query.filters).toContainEqual(['org_id', 'eq', ORG])
    }
  })

  it('says a connection could not be read, never that it is missing, and sends no key', async () => {
    const logged = serverLog()
    state.db.failures['engine_connections:select'] = { code: '42501', message: 'permission denied for table engine_connections' }

    expect(await testEngineConnection(CONN)).toEqual({ ok: false, key: 'err.unexpected' })
    expect(await connectEngine(form({ engine: 'n8n', label: '', base_url: 'https://n8n.other.example.com', api_key: 'key-1' }))).toEqual({
      ok: false,
      key: 'err.unexpected',
    })
    expect(logged()).toContain('reading engine_connections failed: 42501')
    expect(state.adapter.probe).not.toHaveBeenCalled()
    expect(writes()).toHaveLength(0)
  })
})

describe('a test whose key was replaced while it ran', () => {
  it('keeps nothing of the old key’s answer over the new one, and says so', async () => {
    const replaced = { api_key_ciphertext: 'sealed(new-key)', status: 'connected', last_error: null }
    state.adapter.probe.mockImplementation(async () => {
      state.db.tables.engine_connections = [connection(replaced)]
      return { ok: false, error: { kind: 'unauthorized' } }
    })

    expect(await testEngineConnection(CONN)).toEqual({ ok: false, key: 'engine.err.changed' })
    expect(state.db.tables.engine_connections?.[0]).toMatchObject(replaced)
  })

  it('says a result that could not be kept was not kept', async () => {
    serverLog()
    state.db.failures['engine_connections:update'] = { code: '57014', message: 'timeout' }
    state.adapter.probe.mockResolvedValue(accepted(3))

    expect(await testEngineConnection(CONN)).toMatchObject({ ok: false, key: 'err.saveFailed' })
  })
})

describe('pacing — every engine call counts against the person (CL-77)', () => {
  it('refuses the call past the minute’s limit before the engine is asked', async () => {
    state.adapter.getWorkflow.mockResolvedValue({ ok: true, value: { steps: [], links: [], truncated: false } })
    for (let i = 0; i < 30; i += 1) {
      expect((await viewEngineWorkflow(CONN, 'Xy12')).ok).toBe(true)
    }
    expect(await viewEngineWorkflow(CONN, 'Xy12')).toEqual({ ok: false, key: 'eng.err.tooMany' })
    expect(state.adapter.getWorkflow).toHaveBeenCalledTimes(30)
  })

  it('counts a new connection’s first try, too', async () => {
    state.adapter.getWorkflow.mockResolvedValue({ ok: true, value: { steps: [], links: [], truncated: false } })
    for (let i = 0; i < 30; i += 1) await viewEngineWorkflow(CONN, 'Xy12')
    const res = await connectEngine(form({ engine: 'n8n', label: 'Second', base_url: 'https://n8n.other.example.com/', api_key: 'key-1' }))
    expect(res).toEqual({ ok: false, key: 'eng.err.tooMany' })
    expect(state.adapter.probe).not.toHaveBeenCalled()
    expect(writes()).toHaveLength(0)
  })

  it('counts a key being tried before it is stored, too', async () => {
    state.adapter.getWorkflow.mockResolvedValue({ ok: true, value: { steps: [], links: [], truncated: false } })
    for (let i = 0; i < 30; i += 1) await viewEngineWorkflow(CONN, 'Xy12')
    const res = await replaceEngineKey(form({ connection_id: CONN, api_key: 'new-key' }))
    expect(res).toEqual({ ok: false, key: 'eng.err.tooMany' })
    expect(state.adapter.probe).not.toHaveBeenCalled()
  })
})

/**
 * A connection removed takes its runs with it and their publications (the cascades of 0016 and 0020). A cover kept
 * for one of those publications that had not ended (ADR-151) is an object in storage, not a row that could follow
 * them, so it is let go here, once the connection is gone. The cascade itself is the database's and is not played.
 */
describe('removeEngineConnection', () => {
  const OTHER_CONN = '22222222-2222-4222-8222-222222222223'
  const ACCOUNT = '55555555-5555-4555-8555-555555555555'
  const runOf = (n: number): string => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`
  const publicationOf = (n: number): string => `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`
  const coverOf = (id: string): string => `covers/${ORG}/${id}.jpg`
  const kept = (): string[] => Object.keys(state.db.objects).sort()
  /** a run of a connection with one publication waiting on it, and the cover that publication kept */
  const waitingOn = (n: number, connectionId: string, status = 'scheduled'): void => {
    ;(state.db.tables.workflow_runs ??= []).push({ id: runOf(n), org_id: ORG, connection_id: connectionId })
    ;(state.db.tables.publications ??= []).push({ id: publicationOf(n), org_id: ORG, run_id: runOf(n), account_id: ACCOUNT, status })
    state.db.objects[coverOf(publicationOf(n))] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' }
  }

  beforeEach(() => {
    state.db.tables.engine_connections = [connection(), connection({ id: OTHER_CONN, base_url: 'https://n8n.other.example.com' })]
  })

  it('lets go of the cover a waiting publication of its runs kept, and leaves another connection’s where it is', async () => {
    waitingOn(1, CONN)
    waitingOn(2, CONN, 'processing')
    waitingOn(3, OTHER_CONN)

    expect(await removeEngineConnection(CONN)).toMatchObject({ ok: true })
    expect(kept()).toEqual([coverOf(publicationOf(3))])
    for (const query of queriesBy(state.db, 'admin')) expect(query.filters).toContainEqual(['org_id', 'eq', ORG])
  })

  it('keeps every cover when the connection could not be removed: its publications still wait, with it', async () => {
    waitingOn(1, CONN)
    state.db.failures['engine_connections:delete'] = { code: '57014', message: 'canceling statement due to statement timeout' }

    expect(await removeEngineConnection(CONN)).toMatchObject({ ok: false, key: 'err.saveFailed' })
    expect(kept()).toEqual([coverOf(publicationOf(1))])
  })

  it('answers not found for a connection that is already gone, and lets no cover go', async () => {
    waitingOn(1, OTHER_CONN)
    state.db.tables.engine_connections = (state.db.tables.engine_connections ?? []).filter((row) => row.id !== CONN)

    expect(await removeEngineConnection(CONN)).toMatchObject({ ok: false, key: 'err.notFound' })
    expect(kept()).toEqual([coverOf(publicationOf(1))])
  })

  it('removes the connection all the same when its waiting publications cannot be read, and the log says a cover may be left', async () => {
    const logged = serverLog()
    waitingOn(1, CONN)
    state.db.failures['workflow_runs:select'] = { code: '57014', message: 'canceling statement due to statement timeout' }

    expect(await removeEngineConnection(CONN)).toMatchObject({ ok: true })
    expect(logged()).toContain(`a cover kept for engine connection ${CONN}`)
  })

  it('finds every waiting publication past the rows one read answers with, and the runs of a hundred and one of them', async () => {
    state.db.maxRows = 100
    for (let n = 1; n <= 101; n += 1) waitingOn(n, CONN)

    expect(await removeEngineConnection(CONN)).toMatchObject({ ok: true })
    expect(kept()).toEqual([])
  })
})

describe('readConnectionLeaving (W-170)', () => {
  const ACCOUNT = '55555555-5555-4555-8555-555555555555'
  const RUN = '33333333-3333-4333-8333-000000000001'

  beforeEach(() => {
    state.db.tables.engine_connections = [connection()]
    state.db.tables.publishing_accounts = [{ id: ACCOUNT, org_id: ORG, platform: 'instagram' }]
    state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN }]
    state.db.tables.publications = [
      { id: '44444444-4444-4444-8444-000000000001', org_id: ORG, run_id: RUN, account_id: ACCOUNT, status: 'scheduled', external_id: null, options: {} },
      { id: '44444444-4444-4444-8444-000000000002', org_id: ORG, run_id: RUN, account_id: ACCOUNT, status: 'published', external_id: '17900', options: {} },
    ]
  })

  it('says what removing the connection takes with it, to a role that may remove it, and writes nothing', async () => {
    expect(await readConnectionLeaving(CONN)).toEqual({ ok: true, value: { cancelled: 1, atPlatform: 0 } })
    expect(queriesBy(state.db, 'admin').every((query) => query.op === 'select')).toBe(true)
    for (const query of queriesBy(state.db, 'admin')) expect(query.filters).toContainEqual(['org_id', 'eq', ORG])
  })

  it('refuses a role that may not remove engines before it reads anything', async () => {
    for (const role of ['member', 'viewer'] as const) {
      state.role = role
      expect(await readConnectionLeaving(CONN)).toMatchObject({ ok: false })
    }
    expect(queriesBy(state.db, 'admin').filter((query) => query.table === 'publications')).toEqual([])
  })

  it('refuses an id that is not one', async () => {
    expect(await readConnectionLeaving('../engines')).toMatchObject({ ok: false, key: 'err.invalid' })
  })
})

describe("telling the organisation's open pages, after the write (ADR-091)", () => {
  const runOne = { id: 'r-1', workflowId: 'wf-1', workflowName: 'One', status: 'succeeded', startedAt: '2026-10-23T08:00:00.000Z', finishedAt: null, error: null }

  it('announces a saved connection once it is written, and nothing when the save was refused', async () => {
    state.adapter.probe.mockResolvedValue(accepted(2))
    await connectEngine(form({ engine: 'n8n', label: 'Second', base_url: 'https://n8n.other.example.com/', api_key: 'live-key' }))
    expect(state.published).toEqual([{ orgId: ORG, topic: 'connections', writesBefore: 1 }])

    state.published = []
    await connectEngine(form({ engine: 'n8n', label: 'Again', base_url: STORED_HOST, api_key: 'live-key' }))
    expect(state.published).toEqual([])
  })

  it('announces a re-test, a new key and a removal, and not a key the engine refused', async () => {
    state.adapter.probe.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })
    await replaceEngineKey(form({ connection_id: CONN, api_key: 'typo' }))
    expect(state.published).toEqual([])

    state.adapter.probe.mockResolvedValue(accepted(3))
    await replaceEngineKey(form({ connection_id: CONN, api_key: 'good' }))
    await testEngineConnection(CONN)
    await removeEngineConnection(CONN)
    expect(state.published.map((p) => p.topic)).toEqual(['connections', 'connections', 'connections'])
    expect(state.published.every((p) => p.orgId === ORG && p.writesBefore > 0)).toBe(true)
  })

  it('announces synced runs, and nothing when the engine refused', async () => {
    state.adapter.listRuns.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } })
    await syncEngineRuns(CONN)
    expect(state.published).toEqual([])

    state.adapter.listRuns.mockResolvedValue({ ok: true, value: [runOne] })
    await syncEngineRuns(CONN)
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs', writesBefore: 1 }])
  })

  // A sync writes in steps (`writeSync`), and a step that fails leaves the steps before it written.
  describe('when a sync write fails', () => {
    const TIMEOUT = { code: '57014', message: 'canceling statement due to statement timeout' }
    const failedSync = { ok: false, key: 'err.saveFailed', params: { detail: isolate(TIMEOUT.message) } }
    const ended = { ...runOne, finishedAt: '2026-10-23T08:00:03.000Z' }

    it('tells the pages about the runs written before it, and still says the sync failed', async () => {
      // one run the engine says has ended, written first; one it still holds open, refreshed after
      state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'r-open', status: 'queued', finished_at: null, progress: null }]
      state.db.failures['workflow_runs:update'] = TIMEOUT
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [ended, { ...runOne, id: 'r-open', status: 'running' }] })

      expect(await syncEngineRuns(CONN)).toEqual(failedSync)
      expect(state.db.tables.workflow_runs).toContainEqual(expect.objectContaining({ engine_run_id: 'r-1', status: 'succeeded' }))
      expect(state.published).toEqual([{ orgId: ORG, topic: 'runs', writesBefore: 2 }])
      expect(state.revalidated).toEqual(expect.arrayContaining(['/runs', '/overview']))
    })

    it('tells the pages nothing when no write landed', async () => {
      state.db.failures['workflow_runs:upsert'] = TIMEOUT
      state.adapter.listRuns.mockResolvedValue({ ok: true, value: [ended] })

      expect(await syncEngineRuns(CONN)).toEqual(failedSync)
      expect(state.published).toEqual([])
      expect(state.revalidated).toEqual([])
    })
  })
})

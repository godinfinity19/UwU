import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase'

import { signRunEvent } from './run-signature'

/**
 * A run event at its boundary (ADR-091 rule 6): stored for the connection's own
 * organisation, linked to its install, and told to that organisation's pages
 * only when it carries the connection's signature inside the replay window. A
 * late event never reopens a finished run.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const CONN = '22222222-2222-4222-8222-222222222222'
const SECRET = 'whsec-of-this-connection'
const NOW = Date.UTC(2026, 9, 26, 12, 0, 30)
const TS = String(Math.floor(NOW / 1000))

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  published: [] as Array<{ orgId: string; topic: string }>,
}))

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1') }))
vi.mock('./publish', () => ({
  publishLive: async (orgId: string, topic: string) => {
    state.published.push({ orgId, topic })
  },
}))

const { ingestRunEvent } = await import('./run-ingest')

const event = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    runId: 'r-1',
    workflowId: 'wf-1',
    workflowName: 'Daily report',
    status: 'succeeded',
    startedAt: '2026-10-26T11:59:00Z',
    finishedAt: '2026-10-26T12:00:10Z',
    error: null,
    ...overrides,
  })

async function deliver(body: string, init: { secret?: string; timestamp?: string; connectionId?: string } = {}) {
  const timestamp = init.timestamp ?? TS
  return ingestRunEvent({
    connectionId: init.connectionId ?? CONN,
    timestamp,
    signature: await signRunEvent(init.secret ?? SECRET, Number(timestamp), body),
    body,
    now: NOW,
  })
}

const writes = () => queriesBy(state.db, 'admin').filter((q) => q.op !== 'select')

beforeEach(() => {
  state.db = fakeDatabase()
  state.published = []
  state.db.tables.engine_connections = [{ id: CONN, org_id: ORG, webhook_secret_ciphertext: `sealed(${SECRET})` }]
  state.db.tables.workflow_installs = [
    { id: 'install-mine', org_id: ORG, connection_id: CONN, engine_workflow_id: 'wf-1' },
    { id: 'install-theirs', org_id: OTHER_ORG, connection_id: CONN, engine_workflow_id: 'wf-1' },
  ]
  state.db.tables.workflow_runs = []
})

describe('ingestRunEvent', () => {
  it("stores a signed run for the connection's organisation, linked to its install, and tells its pages", async () => {
    await expect(deliver(event({ orgId: OTHER_ORG }))).resolves.toBe('stored')

    const [upsert] = writes()
    expect(upsert?.op).toBe('upsert')
    expect(upsert?.values).toMatchObject({
      org_id: ORG,
      connection_id: CONN,
      install_id: 'install-mine',
      engine_run_id: 'r-1',
      engine_workflow_id: 'wf-1',
      status: 'succeeded',
      finished_at: '2026-10-26T12:00:10Z',
    })
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }])
  })

  it('refuses an event signed with another secret, and writes nothing', async () => {
    await expect(deliver(event(), { secret: 'a-guess' })).resolves.toBe('unsigned')
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('refuses a replayed event before it reads anything', async () => {
    const old = String(Number(TS) - 3600)

    await expect(deliver(event(), { timestamp: old })).resolves.toBe('stale')
    expect(state.db.queries).toHaveLength(0)
  })

  it('answers not found for an unknown connection, and for a malformed id without a query', async () => {
    await expect(deliver(event(), { connectionId: '33333333-3333-4333-8333-333333333333' })).resolves.toBe('not-found')
    const queries = state.db.queries.length

    await expect(deliver(event(), { connectionId: '../connections' })).resolves.toBe('not-found')
    expect(state.db.queries).toHaveLength(queries)
  })

  it('never answers not found for a connection it could not read, so the sender sends the event again', async () => {
    state.db.failures['engine_connections:select'] = { code: '08006', message: 'connection failure' }

    await expect(deliver(event())).rejects.toMatchObject({ code: '08006' })
    expect(writes()).toHaveLength(0)
  })

  it('refuses a signed body that is not a run event', async () => {
    for (const body of ['{', event({ status: 'exploded' }), event({ runId: '' }), event({ startedAt: 'yesterday' })]) {
      await expect(deliver(body)).resolves.toBe('invalid')
    }
    expect(writes()).toHaveLength(0)
  })

  it('never takes a finished run back to running when the earlier event arrives late', async () => {
    state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'succeeded', finished_at: '2026-10-26T12:00:10Z' } as Row]

    await expect(deliver(event({ status: 'running', finishedAt: null }))).resolves.toBe('ignored')
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('stores a running run with no end yet', async () => {
    await expect(deliver(event({ status: 'running', finishedAt: null }))).resolves.toBe('stored')
    expect(writes()[0]?.values).toMatchObject({ status: 'running', finished_at: null })
  })

  // A database without 0019 answers this read with 42703; any other failed read is the same case.
  it('writes nothing over a run it could not read, so a late event cannot reopen it', async () => {
    state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'succeeded', finished_at: '2026-10-26T12:00:10Z' } as Row]
    state.db.failures['workflow_runs:select'] = { code: '42703', message: 'column workflow_runs.progress does not exist' }

    await expect(deliver(event({ status: 'running', finishedAt: null }))).rejects.toMatchObject({ code: '42703' })
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('writes nothing when it could not read which install the run belongs to, so no run loses its link', async () => {
    state.db.failures['workflow_installs:select'] = { code: '08006', message: 'connection failure' }

    await expect(deliver(event())).rejects.toMatchObject({ code: '08006' })
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })
})

describe('a run event that carries progress (ADR-098)', () => {
  const stages = [
    { id: 'tools', expected: 2, state: 'done', elapsed: 1.2 },
    { id: 'encode', expected: 38, state: 'running', fraction: 0.5, elapsed: 19 },
  ]
  const KEPT = { seq: 5, stages, receivedAt: '2026-10-26T12:00:20.000Z', floor: 0.525 }
  const running = (progress: unknown): string => event({ status: 'running', finishedAt: null, progress })
  const storedRun = (progress: unknown): Row => ({ org_id: ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'running', finished_at: null, progress }) as Row

  it('keeps the report beside the run, stamped with our own clock and how far the run has come', async () => {
    await expect(deliver(running({ seq: 3, stages }))).resolves.toBe('stored')

    expect(writes()[0]?.values).toMatchObject({
      status: 'running',
      // (2 + half of 38) of 40
      progress: { seq: 3, stages, receivedAt: new Date(NOW).toISOString(), floor: 0.525 },
    })
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }])
  })

  it('stores nothing the contract does not name', async () => {
    await deliver(running({ seq: 3, title: 'my video', stages: [{ ...stages[1], words: 'spoken text' }] }))

    expect(JSON.stringify(writes()[0]?.values)).not.toMatch(/my video|spoken text/)
  })

  it('leaves what is kept alone when a report is not newer', async () => {
    state.db.tables.workflow_runs = [storedRun(KEPT)]

    await expect(deliver(running({ seq: 4, stages: [{ id: 'tools', expected: 2, state: 'running', fraction: 0.1 }] }))).resolves.toBe('stored')
    expect(writes()[0]?.values).not.toHaveProperty('progress')
  })

  it('never lets a revised plan take the run back', async () => {
    state.db.tables.workflow_runs = [storedRun(KEPT)]

    // a stage was added: (2 + 19) of 80 is 0.2625, below what the run had shown
    await deliver(running({ seq: 6, stages: [...stages, { id: 'decode', expected: 40, state: 'pending' }] }))
    expect(writes()[0]?.values).toMatchObject({ progress: { seq: 6, floor: 0.525 } })
  })

  it('leaves what is kept alone for an event that carries no progress', async () => {
    state.db.tables.workflow_runs = [storedRun(KEPT)]

    await expect(deliver(event())).resolves.toBe('stored')
    expect(writes()[0]?.values).toMatchObject({ status: 'succeeded' })
    expect(writes()[0]?.values).not.toHaveProperty('progress')
  })

  it('refuses an event whose progress is malformed, and writes nothing', async () => {
    await expect(deliver(running({ seq: 3, stages: [{ id: 'encode', expected: 38, state: 'paused' }] }))).resolves.toBe('invalid')
    expect(writes()).toHaveLength(0)
  })

  it('starts afresh when what is kept cannot be read', async () => {
    state.db.tables.workflow_runs = [storedRun('not a report')]

    await deliver(running({ seq: 1, stages }))
    expect(writes()[0]?.values).toMatchObject({ progress: { seq: 1, floor: 0.525 } })
  })
})

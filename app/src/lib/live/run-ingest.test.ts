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
})

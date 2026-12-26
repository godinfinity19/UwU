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
  told: vi.fn(),
}))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: state.told }))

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

/** Something else writes the run once, between this event's read and its write: a sync, or another event. */
function meanwhile(change: (runs: Row[]) => void): void {
  let done = false
  state.db.beforeWrite = (query) => {
    if (done || query.table !== 'workflow_runs') return
    done = true
    change((state.db.tables.workflow_runs ??= []))
  }
}

beforeEach(() => {
  state.db = fakeDatabase()
  state.published = []
  state.told.mockReset()
  state.db.unique = { workflow_runs: ['connection_id', 'engine_run_id'] }
  state.db.tables.engine_connections = [{ id: CONN, org_id: ORG, webhook_secret_ciphertext: `sealed(${SECRET})` }]
  state.db.tables.workflow_installs = [
    { id: 'install-mine', org_id: ORG, connection_id: CONN, engine_workflow_id: 'wf-1', status: 'active' },
    { id: 'install-theirs', org_id: OTHER_ORG, connection_id: CONN, engine_workflow_id: 'wf-1', status: 'active' },
  ]
  state.db.tables.workflow_runs = []
})

describe('ingestRunEvent', () => {
  it("stores a signed run for the connection's organisation, linked to its install, and tells its pages", async () => {
    await expect(deliver(event({ orgId: OTHER_ORG }))).resolves.toBe('stored')

    expect(state.db.tables.workflow_runs).toEqual([
      expect.objectContaining({
        org_id: ORG,
        connection_id: CONN,
        install_id: 'install-mine',
        engine_run_id: 'r-1',
        engine_workflow_id: 'wf-1',
        status: 'succeeded',
        finished_at: '2026-10-26T12:00:10Z',
      }),
    ])
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }])
  })

  it('links a run to the live install when its twin was marked removed (0059)', async () => {
    state.db.tables.workflow_installs?.unshift({ id: 'install-twin', org_id: ORG, connection_id: CONN, engine_workflow_id: 'wf-1', status: 'removed' })

    await expect(deliver(event())).resolves.toBe('stored')

    expect(state.db.tables.workflow_runs).toEqual([expect.objectContaining({ install_id: 'install-mine' })])
  })

  it("updates only the connection's own organisation's run, never another's of the same id", async () => {
    const theirs: Row = { org_id: OTHER_ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'running', finished_at: null, progress: null }
    const untouched = structuredClone(theirs)
    // theirs first: an update that dropped the organisation would reach it before ours
    state.db.tables.workflow_runs = [theirs, { org_id: ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'running', finished_at: null, progress: null }]

    await expect(deliver(event())).resolves.toBe('stored')
    expect(state.db.tables.workflow_runs?.[0]).toEqual(untouched)
    expect(state.db.tables.workflow_runs?.[1]).toMatchObject({ status: 'succeeded', finished_at: '2026-10-26T12:00:10Z' })
  })

  // The update asks for a count, and a write that matched no row is read as a run that changed under it: without
  // the count every write of a stored run would be tried again and the sender would hear 503.
  it('takes a write of a stored run that landed as stored: one write, and its pages told once', async () => {
    state.db.tables.workflow_runs = [{ org_id: ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'running', finished_at: null, progress: null }]

    await expect(deliver(event())).resolves.toBe('stored')
    expect(writes()).toEqual([expect.objectContaining({ op: 'update', table: 'workflow_runs' })])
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

  // docs/api.md: "an older or repeated one changes nothing"
  it('changes nothing for a late or a repeated report on an event that has not ended: not its progress, its status or its times', async () => {
    const run = { ...storedRun(KEPT), started_at: '2026-10-26T11:59:30Z' }
    state.db.tables.workflow_runs = [run]
    const before = structuredClone(run)
    // a waiting run's event starts it when it was accepted (addons/media/uwu_media/runs.py), before it ran
    const late = event({ status: 'queued', finishedAt: null, startedAt: '2026-10-26T11:59:00Z', progress: { seq: 4, stages: [{ id: 'tools', expected: 2, state: 'pending' }] } })

    await expect(deliver(late)).resolves.toBe('ignored')
    await expect(deliver(running({ seq: 5, stages }))).resolves.toBe('ignored')
    expect(writes()).toHaveLength(0)
    expect(state.db.tables.workflow_runs).toEqual([before])
    expect(state.published).toEqual([])
  })

  // After a restart the media service ends a run it was working as failed, numbered from the reports its log
  // holds (addons/media/uwu_media/runs.py `_cut_short`); a report the log missed can leave that number at or
  // under the one kept here. Dropped whole, that event would leave the run running for good.
  it('still ends a run that has not ended on an event that ends it, keeping the report it holds', async () => {
    const run = { ...storedRun(KEPT), started_at: '2026-10-26T11:59:30Z', error: null }
    state.db.tables.workflow_runs = [run]
    const interrupted = event({
      status: 'failed',
      startedAt: '2026-10-26T11:59:00Z',
      finishedAt: '2026-10-26T12:00:28Z',
      error: 'encode: interrupted',
      progress: { seq: 5, stages: [{ ...stages[0] }, { ...stages[1], state: 'failed' }] },
    })

    await expect(deliver(interrupted)).resolves.toBe('stored')
    expect(state.db.tables.workflow_runs).toEqual([
      {
        ...run,
        status: 'failed',
        finished_at: '2026-10-26T12:00:28Z',
        error: 'encode: interrupted',
        synced_at: new Date(NOW).toISOString(),
      },
    ])
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }])
    // the event that ends it is where its failure is told (ADR-203)
    expect(state.told.mock.calls).toEqual([['run.failed', '[runs] run r-1 failed on its server: encode: interrupted', 'warning', { why: 'interrupted' }]])
  })

  it('never rewrites a run that has ended with a report that is not newer: a repeated last event changes nothing', async () => {
    const ended = { ...storedRun({ ...KEPT, seq: 9 }), status: 'succeeded', finished_at: '2026-10-26T12:00:10Z' }
    state.db.tables.workflow_runs = [ended]
    const before = structuredClone(ended)

    await expect(deliver(event({ status: 'failed', error: 'encode: interrupted', progress: { seq: 9, stages } }))).resolves.toBe('ignored')
    expect(writes()).toHaveLength(0)
    expect(state.told).not.toHaveBeenCalled()
    expect(state.db.tables.workflow_runs).toEqual([before])
    expect(state.published).toEqual([])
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

  // The guard is in the write itself: a sync or another event that lands between this event's read and its
  // write is read again, never written over (ISSUES W-47).
  describe('when the run changes between the read and the write', () => {
    it('never reopens a run that ended in between', async () => {
      state.db.tables.workflow_runs = [storedRun(KEPT)]
      meanwhile(([ours]) => Object.assign(ours ?? {}, { status: 'failed', finished_at: '2026-10-26T12:00:25Z' }))

      await expect(deliver(running({ seq: 6, stages }))).resolves.toBe('ignored')
      expect(state.db.tables.workflow_runs).toEqual([expect.objectContaining({ status: 'failed', finished_at: '2026-10-26T12:00:25Z', progress: KEPT })])
      expect(state.published).toEqual([])
    })

    it('never writes its report over a newer one stored in between', async () => {
      state.db.tables.workflow_runs = [storedRun(KEPT)]
      const newer = { ...KEPT, seq: 7 }
      meanwhile(([ours]) => Object.assign(ours ?? {}, { progress: newer }))

      await expect(deliver(running({ seq: 6, stages }))).resolves.toBe('ignored')
      expect(state.db.tables.workflow_runs?.[0]?.progress).toEqual(newer)
    })

    it('never writes an ending whose report is not newer over a run that ended in between', async () => {
      state.db.tables.workflow_runs = [storedRun(KEPT)]
      meanwhile(([ours]) => Object.assign(ours ?? {}, { status: 'succeeded', finished_at: '2026-10-26T12:00:25Z' }))

      const interrupted = event({ status: 'failed', finishedAt: '2026-10-26T12:00:28Z', error: 'encode: interrupted', progress: { seq: 5, stages } })
      await expect(deliver(interrupted)).resolves.toBe('ignored')
      expect(state.db.tables.workflow_runs).toEqual([expect.objectContaining({ status: 'succeeded', finished_at: '2026-10-26T12:00:25Z', progress: KEPT })])
      expect(state.published).toEqual([])
    })

    it('decides again against a run that was first stored in between', async () => {
      meanwhile((runs) => runs.push({ org_id: ORG, connection_id: CONN, engine_run_id: 'r-1', status: 'succeeded', finished_at: '2026-10-26T12:00:25Z', progress: null }))

      await expect(deliver(running({ seq: 3, stages }))).resolves.toBe('ignored')
      expect(state.db.tables.workflow_runs).toEqual([expect.objectContaining({ status: 'succeeded', finished_at: '2026-10-26T12:00:25Z' })])
    })

    it('still writes its report over an older one stored in between, once it has read it', async () => {
      state.db.tables.workflow_runs = [storedRun(KEPT)]
      meanwhile(([ours]) => Object.assign(ours ?? {}, { progress: { ...KEPT, seq: 6 } }))

      await expect(deliver(running({ seq: 8, stages }))).resolves.toBe('stored')
      expect(state.db.tables.workflow_runs?.[0]?.progress).toMatchObject({ seq: 8 })
    })

    it('throws when the run changes under every write, so the route answers 503 and the event is sent again', async () => {
      state.db.tables.workflow_runs = [storedRun({ ...KEPT, seq: 1 })]
      // before every write, another report lands, each still older than this one
      state.db.beforeWrite = () => {
        const [ours] = state.db.tables.workflow_runs ?? []
        const kept = ours?.progress as { seq: number } | undefined
        if (ours && kept) ours.progress = { ...KEPT, seq: kept.seq + 1 }
      }

      await expect(deliver(running({ seq: 9, stages }))).rejects.toThrow(/changed/)
      expect(state.db.tables.workflow_runs?.[0]?.progress).not.toMatchObject({ seq: 9 })
      expect(state.published).toEqual([])
    })
  })
})

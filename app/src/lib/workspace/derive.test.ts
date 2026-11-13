import { describe, expect, it } from 'vitest'

import { stateOf } from '@/lib/engines/registry'

import { deriveWorkspace } from './derive'
import { EMPTY_WORKSPACE, type EngineConnection, type WorkflowInstall, type WorkflowRun, type WorkspaceData } from './types'

const NOW = new Date('2026-10-23T12:00:00.000Z')
const ORG = '11111111-1111-4111-8111-111111111111'
const CONN = '22222222-2222-4222-8222-222222222222'

function connection(over: Partial<EngineConnection> = {}): EngineConnection {
  return {
    id: CONN,
    orgId: ORG,
    engine: 'n8n',
    label: 'Shop',
    baseUrl: 'https://n8n.example.com',
    status: 'connected',
    lastTestedAt: NOW.toISOString(),
    lastError: null,
    hasWebhookSecret: true,
    workflowCount: 3,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  }
}

function install(over: Partial<WorkflowInstall> = {}): WorkflowInstall {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    orgId: ORG,
    connectionId: CONN,
    templateId: 'lead-capture',
    templateVersion: 1,
    engineWorkflowId: '7',
    status: 'active',
    lastError: null,
    installedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  }
}

let seq = 0
function run(over: Partial<WorkflowRun> = {}): WorkflowRun {
  seq += 1
  return {
    id: `44444444-4444-4444-8444-${String(seq).padStart(12, '0')}`,
    orgId: ORG,
    connectionId: CONN,
    installId: null,
    engineRunId: String(seq),
    engineWorkflowId: '7',
    workflowName: 'Lead capture',
    status: 'succeeded',
    startedAt: '2026-10-23T11:00:00.000Z',
    finishedAt: '2026-10-23T11:00:10.000Z',
    error: null,
    syncedAt: NOW.toISOString(),
    progress: null,
    ...over,
  }
}

const data =(over: Partial<WorkspaceData>): WorkspaceData => ({ ...EMPTY_WORKSPACE, ...over })

describe('setup ladder', () => {
  it('is a first run with nothing done on an empty workspace', () => {
    const v = deriveWorkspace(EMPTY_WORKSPACE, NOW)
    expect(v.setup.firstRun).toBe(true)
    expect(v.setup.doneCount).toBe(0)
    expect(v.setup.steps.map((s) => s.id)).toEqual(['engine', 'workflow', 'run'])
  })

  it('counts a step done only when its real thing exists — an erroring connection does not count', () => {
    expect(deriveWorkspace(data({ connections: [connection({ status: 'error' })] }), NOW).setup.doneCount).toBe(0)
    expect(deriveWorkspace(data({ connections: [connection()] }), NOW).setup.doneCount).toBe(1)
    expect(
      deriveWorkspace(data({ connections: [connection()], installs: [install()], runs: [run()] }), NOW).setup.doneCount,
    ).toBe(3)
  })
})

describe('engines', () => {
  it('groups connections under every registry engine in order, with counts', () => {
    const v = deriveWorkspace(data({ connections: [connection(), connection({ id: '55555555-5555-4555-8555-555555555555', status: 'error' })] }), NOW)
    expect(v.engines.map((e) => e.entry.id)).toEqual(['n8n', 'make', 'zapier', 'albato'])
    expect(v.engines[0]).toMatchObject({ connectedCount: 1, errorCount: 1 })
    expect(v.engines[1]).toMatchObject({ connectedCount: 0, errorCount: 0 })
    // the state is the registry's, never a literal here — flipping an engine must not need this file
    for (const e of v.engines) expect(e.state, e.entry.id).toBe(stateOf(e.entry.id))
  })
})

describe('runs', () => {
  it('computes the success rate over finished runs only', () => {
    const v = deriveWorkspace(
      data({ runs: [run(), run(), run({ status: 'failed' }), run({ status: 'running', finishedAt: null }), run({ status: 'cancelled' })] }),
      NOW,
    )
    expect(v.runs.counts).toEqual({ queued: 0, running: 1, succeeded: 2, failed: 1, cancelled: 1 })
    expect(v.runs.successRate).toBeCloseTo(2 / 3)
    expect(v.runs.running).toHaveLength(1)
  })

  it('has no success rate until something finished', () => {
    expect(deriveWorkspace(data({ runs: [run({ status: 'running', finishedAt: null })] }), NOW).runs.successRate).toBeNull()
  })

  it('counts a failure as recent only inside the 24h window', () => {
    const recent = run({ status: 'failed', finishedAt: '2026-10-23T00:00:00.000Z' })
    const old = run({ status: 'failed', finishedAt: '2026-10-21T00:00:00.000Z' })
    const v = deriveWorkspace(data({ runs: [recent, old] }), NOW)
    expect(v.runs.failedRecently.map((r) => r.id)).toEqual([recent.id])
    expect(v.counts['/runs']).toBe(1)
  })

  it('finds the latest run instant across started and finished', () => {
    const v = deriveWorkspace(
      data({ runs: [run({ startedAt: '2026-10-22T10:00:00.000Z', finishedAt: '2026-10-22T10:01:00.000Z' }), run({ startedAt: '2026-10-23T09:00:00.000Z', finishedAt: null, status: 'running' })] }),
      NOW,
    )
    expect(v.runs.lastAt).toBe('2026-10-23T09:00:00.000Z')
  })
})

describe('alerts', () => {
  it('speaks in message keys, one per erroring connection, failing install, recent failures and pending servers', () => {
    const v = deriveWorkspace(
      data({
        connections: [connection({ status: 'error', label: '' })],
        installs: [install({ status: 'error' })],
        runs: [run({ status: 'failed', finishedAt: '2026-10-23T11:00:00.000Z' })],
        servers: [
          {
            id: '66666666-6666-4666-8666-666666666666',
            orgId: ORG,
            provider: 'hetzner',
            region: null,
            plan: null,
            status: 'requested',
            hostname: null,
            connectionId: null,
            requestedAt: NOW.toISOString(),
            readyAt: null,
            lastError: null,
          },
        ],
      }),
      NOW,
    )
    expect(v.alerts.map((a) => a.key)).toEqual(['alert.engine.failed', 'alert.installError', 'alert.runsFailed', 'alert.serverPending'])
    // an unlabelled connection falls back to the engine's brand name, never an empty string
    expect(v.alerts[0]?.params).toEqual({ label: 'n8n' })
    expect(v.counts['/engines']).toBe(1)
    expect(v.servers.pending).toBe(1)
  })

  it('names what is wrong with a failing connection instead of calling every failure “not responding”', () => {
    const alertFor = (over: Partial<EngineConnection>) =>
      deriveWorkspace(data({ connections: [connection({ status: 'error', ...over })] }), NOW).alerts[0]?.key
    expect(alertFor({ lastError: { kind: 'unreachable', detail: 'timeout' } })).toBe('alert.engine.unreachable')
    expect(alertFor({ lastError: { kind: 'unauthorized' } })).toBe('alert.engine.keyRefused')
    expect(alertFor({ lastError: { kind: 'forbidden', detail: 'Permission denied' } })).toBe('alert.engine.requestRefused')
    expect(alertFor({ lastError: { kind: 'elsewhere', zones: ['us1.make.com'] } })).toBe('alert.engine.elsewhere')
    expect(alertFor({ lastError: { kind: 'text', text: 'unauthorized' } })).toBe('alert.engine.failed')
  })

  it('is empty — and so are the nav counts — on a healthy workspace', () => {
    const v = deriveWorkspace(data({ connections: [connection()], runs: [run()] }), NOW)
    expect(v.alerts).toEqual([])
    expect(v.counts).toEqual({ '/engines': undefined, '/runs': undefined, '/workflows': undefined })
  })
})

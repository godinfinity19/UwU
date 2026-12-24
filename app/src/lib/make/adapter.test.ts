import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_LIST_ITEMS, MAX_WORKFLOW_STEPS } from '@/lib/engines/limits'

import { MakeEngine, _internal } from './adapter'

/**
 * Tested at its boundary, like the n8n adapter: a fake `fetch` plays Make, and
 * every assertion is about what the port promises — results, never throws; the
 * token only ever in a header, only ever to a Make zone; payloads never asked for.
 */

const creds = { baseUrl: 'https://eu1.make.com', apiKey: 'tok-123' }
const engine = new MakeEngine()

type Call = { url: string; init: RequestInit | undefined }
let calls: Call[]

function respond(handler: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return Promise.resolve(handler(new URL(url), init))
  })
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const org = (id: number, zone: string | null = 'eu1.make.com', teams: { id: number }[] = [{ id: 7 }]) => ({ id, name: `Org ${id}`, zone, teams })
const scenario = (id: number, extra: Record<string, unknown> = {}) => ({ id, name: `Scenario ${id}`, isActive: true, isPaused: false, ...extra })

/** A small Make: one org in eu1, the given scenarios, and a log handler per scenario id. */
function make(scenarios: unknown[], logs: (id: string) => Response = () => json({ scenarioLogs: [] })) {
  respond((url) => {
    if (url.pathname === '/api/v2/organizations') return json({ organizations: [org(1)] })
    if (url.pathname === '/api/v2/scenarios') return json({ scenarios })
    const log = /^\/api\/v2\/scenarios\/([^/]+)\/logs$/.exec(url.pathname)
    if (log?.[1]) return logs(decodeURIComponent(log[1]))
    return json({ message: 'unexpected' }, 500)
  })
}

const pathsCalled = () => calls.map((c) => new URL(c.url).pathname)

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resolveBaseUrl — where a Make token may go', () => {
  it('keeps a zone, and reduces any Make dashboard address to its zone', () => {
    expect(engine.resolveBaseUrl('https://eu1.make.com')).toEqual({ ok: true, baseUrl: 'https://eu1.make.com' })
    expect(engine.resolveBaseUrl(' https://US2.make.com/1234/scenarios?folder=3#x ')).toEqual({ ok: true, baseUrl: 'https://us2.make.com' })
    expect(engine.resolveBaseUrl('https://eu1.make.celonis.com/')).toEqual({ ok: true, baseUrl: 'https://eu1.make.celonis.com' })
  })

  it('refuses plain http, so a token never travels in clear', () => {
    expect(engine.resolveBaseUrl('http://eu1.make.com')).toEqual({ ok: false, reason: 'notHttp' })
  })

  it('refuses every host that only looks like a zone', () => {
    for (const input of [
      'https://make.com',
      'https://www.make.com',
      'https://eu3.make.com',
      'https://eu1.make.com.attacker.example',
      'https://attacker.example/eu1.make.com',
      'https://eu1.make.com:8443',
      'https://user:pw@eu1.make.com',
      'https://hook.eu1.make.com',
      'not a url',
    ]) {
      expect(engine.resolveBaseUrl(input), input).toEqual({ ok: false, reason: 'notEngineHost' })
    }
  })

  it('refuses to call a stored address that is not a zone, before any request', async () => {
    respond(() => json({ organizations: [] }))
    const res = await engine.probe({ baseUrl: 'https://n8n.example.com', apiKey: 'tok' })
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(calls).toHaveLength(0)
  })
})

describe('probe', () => {
  it('reads the zone’s organizations, then their scenarios, with the token as a header', async () => {
    make([scenario(1), scenario(2)])
    const res = await engine.probe(creds)
    expect(res).toEqual({ ok: true, value: { version: null, workflowCount: 2 } })
    expect(pathsCalled()).toEqual(['/api/v2/organizations', '/api/v2/scenarios'])
    for (const c of calls) {
      expect(new URL(c.url).host).toBe('eu1.make.com')
      expect((c.init?.headers as Record<string, string>).authorization).toBe('Token tok-123')
      expect(c.url).not.toContain('tok-123')
    }
    expect(new URL(calls[1]?.url ?? '').searchParams.get('organizationId')).toBe('1')
  })

  it('answers null for the count when a page came back full', async () => {
    make(Array.from({ length: 100 }, (_, i) => scenario(i + 1)))
    const res = await engine.probe(creds)
    expect(res.ok && res.value.workflowCount).toBeNull()
  })

  it('names the zones a token’s organizations live in when none is in the chosen one', async () => {
    respond(() => json({ organizations: [org(1, 'us1.make.com'), org(2, 'https://US2.make.com/'), org(3, 'us1.make.com')] }))
    const res = await engine.probe(creds)
    expect(res).toEqual({ ok: false, error: { kind: 'elsewhere', zones: ['us1.make.com', 'us2.make.com'] } })
    expect(pathsCalled()).toEqual(['/api/v2/organizations'])
  })

  it('says so when the account has no organization at all', async () => {
    respond(() => json({ organizations: [] }))
    expect(await engine.probe(creds)).toEqual({ ok: false, error: { kind: 'elsewhere', zones: [] } })
  })

  it('keeps an organization that does not say where it lives — it answered from this zone', async () => {
    respond((url) => (url.pathname.endsWith('/organizations') ? json({ organizations: [org(5, null)] }) : json({ scenarios: [] })))
    expect(await engine.probe(creds)).toEqual({ ok: true, value: { version: null, workflowCount: 0 } })
  })

  it('turns 401 into unauthorized — the token is not accepted', async () => {
    respond(() => json({ message: 'Invalid access token' }, 401))
    expect(await engine.probe(creds)).toEqual({ ok: false, error: { kind: 'unauthorized' } })
  })

  it('turns 403 into forbidden with Make’s own reason — the token is known, the request is not allowed', async () => {
    // the shape Make answers a plan without API access with (SC403)
    respond(() => json({ detail: 'Forbidden to use token authorization for this organization.', message: 'Permission denied', code: 'SC403' }, 403))
    expect(await engine.probe(creds)).toEqual({
      ok: false,
      error: { kind: 'forbidden', detail: 'Forbidden to use token authorization for this organization.' },
    })
  })

  it('reports a 403 with no body as the status, never a blank reason', async () => {
    respond(() => new Response('', { status: 403 }))
    expect(await engine.setWorkflowActive(creds, '42', true)).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'HTTP 403' } })
  })

  it('reports Make’s own detail line on a rejection', async () => {
    respond(() => json({ message: 'Invalid input', detail: 'Parameter organizationId is required.', code: 'IM005' }, 400))
    expect(await engine.probe(creds)).toEqual({
      ok: false,
      error: { kind: 'rejected', status: 400, detail: 'Parameter organizationId is required.' },
    })
  })

  it('refuses a redirect instead of following it with the token', async () => {
    respond(() => new Response(null, { status: 307, headers: { location: 'https://attacker.example/' } }))
    const res = await engine.probe(creds)
    expect(!res.ok && res.error.kind === 'rejected' && res.error.status).toBe(307)
    expect(calls).toHaveLength(1)
  })
})

describe('listRuns', () => {
  const logRows = [
    { id: 'e5', imtId: '5', timestamp: '2026-10-23T09:00:00.000Z', duration: 1500, status: 1, displayStatus: 'SUCCESS' },
    { id: 'e4', imtId: '4', timestamp: '2026-10-23T08:00:00.000Z', duration: 800, status: 2, displayStatus: 'WARNING' },
    { id: 'e3', imtId: '3', timestamp: '2026-10-23T07:00:00.000Z', duration: 300, status: 3, displayStatus: 'ERROR' },
    { id: 'e2', imtId: '2', timestamp: '2026-10-23T10:00:00.000Z', displayStatus: 'RUNNING' },
    { id: 'e1', imtId: '1', timestamp: '2026-10-23T06:00:00.000Z', displayStatus: 'WAITING', eventType: 'EXECUTION_PAUSED' },
    // an edit to the scenario, not a run: the log carries both
    { id: 'm1', imtId: '0', timestamp: '2026-10-23T05:00:00.000Z', type: 'modify', status: 1 },
  ]

  it('maps Make’s statuses, keeps a warning visible, derives the end, and never reads execution details', async () => {
    make([scenario(42, { name: 'Orders to sheet' })], () => json({ scenarioLogs: logRows }))
    const res = await engine.listRuns(creds, { limit: 10 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.value.map((r) => [r.id, r.status, r.error])).toEqual([
      ['e2', 'running', null],
      ['e5', 'succeeded', null],
      ['e4', 'succeeded', 'WARNING'],
      ['e3', 'failed', null],
      ['e1', 'queued', null],
    ])
    expect(res.value[1]).toMatchObject({
      workflowId: '42',
      workflowName: 'Orders to sheet',
      startedAt: '2026-10-23T09:00:00.000Z',
      finishedAt: '2026-10-23T09:00:01.500Z',
    })
    expect(res.value[0]?.finishedAt).toBeNull()
    expect(calls.some((c) => c.url.includes('/executions'))).toBe(false)
    const logCall = calls.find((c) => c.url.includes('/logs'))
    expect(new URL(logCall?.url ?? '').searchParams.get('pg[limit]')).toBe('10')
  })

  it('falls back to the numeric status when a response carries no displayStatus at all', () => {
    const runs = _internal.toRuns(
      [
        { id: 'a', timestamp: '2026-10-23T09:00:00.000Z', duration: 10, status: 1 },
        { id: 'b', timestamp: '2026-10-23T09:00:00.000Z', duration: 10, status: 2 },
        { id: 'c', timestamp: '2026-10-23T09:00:00.000Z', duration: 10, status: 3 },
        { id: 'd', timestamp: '2026-10-23T09:00:00.000Z', status: 0 },
        { id: 'e', timestamp: '2026-10-23T09:00:00.000Z' },
        { id: 'f', timestamp: '2026-10-23T09:00:00.000Z', status: 9 },
      ],
      { id: '1', name: null },
    )
    expect(runs.map((r) => [r.id, r.status, r.error])).toEqual([
      ['a', 'succeeded', null],
      ['b', 'succeeded', 'WARNING'],
      ['c', 'failed', null],
      ['d', 'queued', null],
    ])
  })

  it('reads at most ten scenarios a sync — the active and most recently edited first', async () => {
    const scenarios = [
      ...Array.from({ length: 11 }, (_, i) => scenario(i + 1, { lastEdit: `2026-10-${String(10 + i).padStart(2, '0')}T00:00:00.000Z` })),
      scenario(99, { isActive: false, lastEdit: '2026-10-23T00:00:00.000Z' }),
    ]
    make(scenarios)
    const res = await engine.listRuns(creds)
    expect(res.ok).toBe(true)
    const read = calls.flatMap((c) => /\/scenarios\/(\d+)\/logs/.exec(c.url)?.[1] ?? [])
    expect(read).toEqual(['11', '10', '9', '8', '7', '6', '5', '4', '3', '2'])
  })

  it('skips a scenario deleted since it was listed, but fails loudly on anything else', async () => {
    make([scenario(1), scenario(2)], (id) => (id === '1' ? json({ message: 'Scenario not found' }, 404) : json({ scenarioLogs: [logRows[0]] })))
    const skipped = await engine.listRuns(creds)
    expect(skipped.ok && skipped.value.map((r) => r.id)).toEqual(['e5'])

    calls = []
    make([scenario(1), scenario(2)], (id) => (id === '1' ? json({ message: 'Internal error' }, 500) : json({ scenarioLogs: [] })))
    const failed = await engine.listRuns(creds)
    expect(!failed.ok && failed.error).toEqual({ kind: 'rejected', status: 500, detail: 'Internal error' })
  })

  it('reads only the scenario it is asked about', async () => {
    make([scenario(1), scenario(2, { name: 'Leads' })], () => json({ scenarioLogs: [logRows[0]] }))
    const res = await engine.listRuns(creds, { workflowId: '2' })
    expect(res.ok && res.value[0]?.workflowName).toBe('Leads')
    expect(calls.filter((c) => c.url.includes('/logs')).map((c) => new URL(c.url).pathname)).toEqual(['/api/v2/scenarios/2/logs'])
  })
})

describe('listWorkflows', () => {
  it('lists scenarios and counts a paused one as not running', async () => {
    make([scenario(1, { lastEdit: '2026-10-20T00:00:00.000Z' }), scenario(2, { isPaused: true }), scenario(3, { isActive: false })])
    const res = await engine.listWorkflows(creds)
    expect(res.ok && res.value).toEqual([
      { id: '1', name: 'Scenario 1', active: true, updatedAt: '2026-10-20T00:00:00.000Z' },
      { id: '2', name: 'Scenario 2', active: false, updatedAt: null },
      { id: '3', name: 'Scenario 3', active: false, updatedAt: null },
    ])
  })
})

describe('answers past a ceiling (SEC-45)', () => {
  it('refuses a scenario page with more items than any engine sends', async () => {
    make(Array.from({ length: MAX_LIST_ITEMS + 1 }, () => 0))
    const res = await engine.listWorkflows(creds)
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(!res.ok && res.error.kind === 'malformed' && res.error.detail).toContain(String(MAX_LIST_ITEMS))
  })

  it('refuses a blueprint with more modules than the ceiling', async () => {
    const flow = Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, i) => ({ id: i, module: 'util:SetVariable' }))
    respond(() => json({ response: { blueprint: { flow } } }))
    const res = await engine.getWorkflow(creds, '42')
    expect(!res.ok && res.error.kind).toBe('malformed')
  })
})

describe('getWorkflow', () => {
  it('reads the live blueprint from the connection’s zone and keeps only its shape', async () => {
    respond(() =>
      json({
        code: 'OK',
        response: {
          blueprint: {
            name: 'Orders',
            flow: [
              { id: 1, module: 'gateway:CustomWebHook', mapper: { secret: 'hook-SECRET' }, metadata: { designer: { x: 0, y: 0, name: 'New order' } } },
              { id: 2, module: 'google-sheets:addRow', mapper: { values: { 0: '{{1.email}}' } }, parameters: { __IMTCONN__: 99 } },
            ],
          },
          version: 3,
        },
      }),
    )
    const res = await engine.getWorkflow(creds, '42')
    expect(calls.map((c) => `${c.init?.method} ${c.url}`)).toEqual(['GET https://eu1.make.com/api/v2/scenarios/42/blueprint?draft=false'])
    expect(res.ok && res.value.steps.map((s) => [s.name, s.starts])).toEqual([
      ['New order', true],
      ['Google Sheets · Add Row', false],
    ])
    expect(JSON.stringify(res)).not.toContain('SECRET')
    expect(JSON.stringify(res)).not.toContain('1.email')
  })

  it('sends the token nowhere but a zone', async () => {
    respond(() => json({}))
    const res = await engine.getWorkflow({ baseUrl: 'https://make.attacker.example', apiKey: 'tok' }, '42')
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(calls).toHaveLength(0)
  })
})

describe('isIdle', () => {
  it('says it cannot tell, and asks Make nothing', async () => {
    respond(() => json({}))
    const res = await engine.isIdle()
    expect(!res.ok && res.error.kind).toBe('unsupported')
    expect(calls).toHaveLength(0)
  })
})

describe('installWorkflow / activation / removal', () => {
  const blueprint = { flow: [{ id: 1, module: 'gateway:CustomWebHook' }], metadata: {} }

  it('creates the scenario in the account’s one team, with blueprint and schedule as JSON strings', async () => {
    respond((url) => (url.pathname.endsWith('/organizations') ? json({ organizations: [org(1)] }) : json({ scenario: { id: 501, name: 'x' } })))
    const res = await engine.installWorkflow(creds, { name: 'Lead capture', document: { blueprint } })
    expect(res).toEqual({ ok: true, value: { workflowId: '501' } })
    const post = calls.find((c) => c.init?.method === 'POST')
    expect(new URL(post?.url ?? '').pathname).toBe('/api/v2/scenarios')
    const body = JSON.parse(String(post?.init?.body)) as { teamId: number; blueprint: string; scheduling: string }
    expect(body.teamId).toBe(7)
    expect(JSON.parse(body.blueprint)).toEqual({ ...blueprint, name: 'Lead capture' })
    expect(JSON.parse(body.scheduling)).toEqual({ type: 'indefinitely', interval: 900 })
  })

  it('asks instead of guessing when the account has several teams', async () => {
    respond(() => json({ organizations: [org(1, 'eu1.make.com', [{ id: 7 }, { id: 8 }])] }))
    const res = await engine.installWorkflow(creds, { name: 'x', document: { blueprint } })
    expect(!res.ok && res.error.kind).toBe('unsupported')
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false)
  })

  it('refuses a definition without a blueprint object, without calling Make', async () => {
    respond(() => json({}))
    const res = await engine.installWorkflow(creds, { name: 'x', document: { nodes: [] } })
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(calls).toHaveLength(0)
  })

  it('moves a schedule written inside the blueprint to where the API reads it', () => {
    const body = _internal.createBody('n', { blueprint: { flow: [], scheduling: { type: 'on-demand' } } }, 3)
    expect(JSON.parse(String(body.scheduling))).toEqual({ type: 'on-demand' })
    expect(JSON.parse(String(body.blueprint))).toEqual({ flow: [], name: 'n' })
  })

  it('starts, stops and deletes through the documented endpoints', async () => {
    respond(() => json({ scenario: { id: 5, isActive: true } }))
    expect(await engine.setWorkflowActive(creds, '5', true)).toEqual({ ok: true, value: undefined })
    expect(await engine.setWorkflowActive(creds, '5', false)).toEqual({ ok: true, value: undefined })
    expect(await engine.removeWorkflow(creds, '5')).toEqual({ ok: true, value: undefined })
    expect(calls.map((c) => `${c.init?.method} ${c.url}`)).toEqual([
      'POST https://eu1.make.com/api/v2/scenarios/5/start',
      'POST https://eu1.make.com/api/v2/scenarios/5/stop',
      'DELETE https://eu1.make.com/api/v2/scenarios/5',
    ])
  })
})

describe('internals', () => {
  it('reads a zone from whatever shape Make sends it in', () => {
    expect(_internal.zoneHost('eu1.make.com')).toBe('eu1.make.com')
    expect(_internal.zoneHost(' https://EU1.make.com/ ')).toBe('eu1.make.com')
    expect(_internal.zoneHost('us1.make.celonis.com:443')).toBe('us1.make.celonis.com')
  })

  it('clamps the limit into the page Make documents', () => {
    expect(_internal.clampLimit(undefined)).toBe(50)
    expect(_internal.clampLimit(0)).toBe(1)
    expect(_internal.clampLimit(5000)).toBe(100)
    expect(_internal.clampLimit(Number.NaN)).toBe(50)
  })
})

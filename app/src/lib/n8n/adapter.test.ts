import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_BODY_BYTES } from '@/lib/engines/http'
import { MAX_LIST_ITEMS, MAX_WORKFLOW_STEPS } from '@/lib/engines/limits'

import { N8nEngine, _internal } from './adapter'

/**
 * The adapter is tested at its boundary: a fake `fetch` plays the engine, and
 * every assertion is about what the port promises — results, never throws;
 * payloads never requested; the key only ever in the header.
 */

const creds = { baseUrl: 'https://n8n.example.com', apiKey: 'k-123' }
const engine = new N8nEngine()

type Call = { url: string; init: RequestInit | undefined }
let calls: Call[]

function respond(handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return Promise.resolve(handler(url, init))
  })
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('probe', () => {
  it('reports the workflow count when one page holds them all, and sends the key as a header', async () => {
    respond(() => json({ data: [{ id: 1, name: 'a', active: true }, { id: '2', name: 'b', active: false }], nextCursor: null }))
    const res = await engine.probe(creds)
    expect(res).toEqual({ ok: true, value: { version: null, workflowCount: 2 } })
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers['X-N8N-API-KEY']).toBe('k-123')
    expect(calls[0]?.url).toBe('https://n8n.example.com/api/v1/workflows?limit=250')
  })

  it('answers null for the count when the engine has more pages than it read', async () => {
    respond(() => json({ data: [{ id: 1, name: 'a', active: true }], nextCursor: 'abc' }))
    const res = await engine.probe(creds)
    expect(res.ok && res.value.workflowCount).toBeNull()
  })

  it('turns 401 into unauthorized, not a throw', async () => {
    respond(() => json({ message: 'unauthorized' }, 401))
    expect(await engine.probe(creds)).toEqual({ ok: false, error: { kind: 'unauthorized' } })
  })

  it('turns 403 into forbidden and keeps what n8n said', async () => {
    respond(() => json({ message: 'Forbidden' }, 403))
    expect(await engine.setWorkflowActive(creds, 'Xy12', false)).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'Forbidden' } })
    expect(calls[0]?.url).toBe('https://n8n.example.com/api/v1/workflows/Xy12/deactivate')
  })

  it('turns a network failure into unreachable with a one-line reason, after the resilient retries', async () => {
    vi.useFakeTimers()
    try {
      respond(() => {
        throw new TypeError('fetch failed\nsecond line')
      })
      const pending = engine.probe(creds)
      await vi.runAllTimersAsync()
      const res = await pending
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.error).toEqual({ kind: 'unreachable', detail: 'fetch failed' })
      expect(calls.length).toBeGreaterThan(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('turns a 200 with the wrong shape into malformed', async () => {
    respond(() => json({ unexpected: true }))
    const res = await engine.probe(creds)
    expect(!res.ok && res.error.kind).toBe('malformed')
  })

  it('refuses a redirect instead of following it toward another host', async () => {
    respond(() => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }))
    const res = await engine.probe(creds)
    expect(!res.ok && res.error.kind === 'rejected' && res.error.status).toBe(302)
    expect(calls).toHaveLength(1)
  })

  it('refuses a base URL that is not http(s) before any request', async () => {
    respond(() => json({ data: [] }))
    const res = await engine.probe({ baseUrl: 'ftp://n8n.example.com', apiKey: 'k' })
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(calls).toHaveLength(0)
  })
})

describe('listRuns', () => {
  it('maps n8n statuses onto the port vocabulary and names workflows, without requesting data', async () => {
    respond((url) => {
      if (url.includes('/executions')) {
        return json({
          data: [
            { id: 10, workflowId: 1, status: 'success', startedAt: '2026-10-23T08:00:00.000Z', stoppedAt: '2026-10-23T08:00:05.000Z' },
            { id: 11, workflowId: 1, status: 'error' },
            { id: 12, workflowId: 2, status: 'running', finished: false },
            { id: 13, workflowId: 2, status: 'waiting' },
            { id: 14, workflowId: 3, status: 'canceled' },
            { id: 15, workflowId: 3, finished: true },
          ],
        })
      }
      return json({ data: [{ id: 1, name: 'Lead capture', active: true }, { id: 2, name: 'Orders', active: true }] })
    })
    const res = await engine.listRuns(creds, { limit: 10 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.value.map((r) => r.status)).toEqual(['succeeded', 'failed', 'running', 'queued', 'cancelled', 'succeeded'])
    expect(res.value[0]).toMatchObject({ id: '10', workflowId: '1', workflowName: 'Lead capture', finishedAt: '2026-10-23T08:00:05.000Z' })
    expect(res.value[4]?.workflowName).toBeNull()
    const executionsCall = calls.find((c) => c.url.includes('/executions'))
    expect(executionsCall?.url).toContain('limit=10')
    expect(executionsCall?.url).not.toContain('includeData')
  })

  describe('a run that is working right now (W-264)', () => {
    const statusAsked = (url: string) => new URL(url).searchParams.get('status')
    /** n8n as its published code answers (1.120 to 2.47): a list leaves out what is running unless asked for it by name. */
    const n8nHolding = ({ running, listed }: { running: readonly unknown[]; listed: readonly unknown[] }) =>
      respond((url) => {
        if (url.includes('/workflows')) return json({ data: [{ id: 1, name: 'Orders', active: true }] })
        return json({ data: statusAsked(url) === 'running' ? running : listed, nextCursor: null })
      })
    const working = { id: 21, workflowId: 1, status: 'running', finished: false, startedAt: '2026-12-22T01:00:00.000Z', stoppedAt: null }
    const ended = (id: number) => ({ id, workflowId: 1, status: 'success', startedAt: '2026-12-22T00:00:00.000Z', stoppedAt: '2026-12-22T00:00:09.000Z' })

    it('is in the list, first, though n8n leaves it out of its own', async () => {
      n8nHolding({ running: [working], listed: [ended(20)] })
      const res = await engine.listRuns(creds, { limit: 10 })
      expect(res.ok && res.value.map((r) => [r.id, r.status, r.workflowName])).toEqual([
        ['21', 'running', 'Orders'],
        ['20', 'succeeded', 'Orders'],
      ])
    })

    it('is asked for within the same workflow and limit', async () => {
      n8nHolding({ running: [], listed: [] })
      await engine.listRuns(creds, { limit: 10, workflowId: 'wf 1' })
      const asked = calls.filter((c) => c.url.includes('/executions')).map((c) => new URL(c.url).searchParams)
      expect(asked.map((q) => [q.get('limit'), q.get('workflowId')])).toEqual([['10', 'wf 1'], ['10', 'wf 1']])
      expect(asked.every((q) => !q.has('includeData'))).toBe(true)
    })

    it('is told once, by its end, when it ended between the two questions', async () => {
      n8nHolding({ running: [working], listed: [ended(21), ended(20)] })
      const res = await engine.listRuns(creds, { limit: 10 })
      expect(res.ok && res.value.map((r) => [r.id, r.status])).toEqual([['21', 'succeeded'], ['20', 'succeeded']])
    })

    it('never makes the answer longer than what was asked for', async () => {
      n8nHolding({ running: [working], listed: [ended(20), ended(19)] })
      const res = await engine.listRuns(creds, { limit: 2 })
      expect(res.ok && res.value.map((r) => r.id)).toEqual(['21', '20'])
    })

    it('is missing, and nothing else is, on an n8n too old to know the word', async () => {
      respond((url) => {
        if (url.includes('/workflows')) return json({ data: [] })
        return statusAsked(url) === 'running' ? json({ message: 'request/query/status must be equal to one of the allowed values' }, 400) : json({ data: [ended(20)] })
      })
      const res = await engine.listRuns(creds, { limit: 10 })
      expect(res.ok && res.value.map((r) => r.id)).toEqual(['20'])
    })

    it('is never left out quietly: an engine that fails on the question fails the list', async () => {
      respond((url) => {
        if (url.includes('/workflows')) return json({ data: [] })
        return statusAsked(url) === 'running' ? json({ message: 'boom' }, 500) : json({ data: [ended(20)] })
      })
      const res = await engine.listRuns(creds, { limit: 10 })
      expect(!res.ok && res.error).toMatchObject({ kind: 'rejected', status: 500 })
    })
  })

  it('clamps the limit into the engine’s accepted range', () => {
    expect(_internal.clampLimit(undefined)).toBe(50)
    expect(_internal.clampLimit(0)).toBe(1)
    expect(_internal.clampLimit(9999)).toBe(250)
    expect(_internal.clampLimit(Number.NaN)).toBe(50)
  })
})

describe('findRun', () => {
  it('says how one run stands, without its data', async () => {
    respond(() => json({ id: 31, workflowId: 1, status: 'error', finished: false, startedAt: '2026-12-22T00:00:00.000Z', stoppedAt: '2026-12-22T00:01:00.000Z' }))
    const res = await engine.findRun(creds, '31')
    expect(res).toEqual({
      ok: true,
      value: { id: '31', workflowId: '1', workflowName: null, status: 'failed', startedAt: '2026-12-22T00:00:00.000Z', finishedAt: '2026-12-22T00:01:00.000Z', error: null },
    })
    expect(calls.map((c) => c.url)).toEqual(['https://n8n.example.com/api/v1/executions/31'])
  })

  it('answers null for a run the engine keeps nothing of', async () => {
    respond(() => json({ message: 'Not Found' }, 404))
    expect(await engine.findRun(creds, '31')).toEqual({ ok: true, value: null })
  })

  it.each([401, 403, 500])('takes a %i for no answer, never for a run that is gone', async (status) => {
    respond(() => json({ message: 'no' }, status))
    expect((await engine.findRun(creds, '31')).ok).toBe(false)
  })

  it('keeps a run id inside its own step of the path', async () => {
    respond(() => json({ message: 'Not Found' }, 404))
    await engine.findRun(creds, '../workflows/1')
    expect(calls[0]?.url).toBe('https://n8n.example.com/api/v1/executions/..%2Fworkflows%2F1')
  })
})

describe('isIdle', () => {
  const statusAsked = (url: string) => new URL(url).searchParams.get('status')
  /** An engine holding one execution, in the state the clock says when each question arrives; null once it has ended. */
  const holding = (states: readonly (string | null)[]) => {
    let question = 0
    respond((url) => {
      const held = states[Math.min(question++, states.length - 1)] ?? null
      return json({ data: held !== null && statusAsked(url) === held ? [{ id: 7, workflowId: 1, status: held }] : [], nextCursor: null })
    })
  }

  it('is true once nothing is queued, waiting or running, each asked by its name', async () => {
    holding([null])
    expect(await engine.isIdle(creds)).toEqual({ ok: true, value: true })
    // a list asked for without a status leaves out what is running (n8n 1.120 to 2.47)
    expect(new Set(calls.map((c) => statusAsked(c.url)))).toEqual(new Set(['new', 'waiting', 'running']))
    expect(calls.every((c) => c.url.startsWith('https://n8n.example.com/api/v1/executions?') && !c.url.includes('includeData'))).toBe(true)
  })

  it.each(['new', 'waiting', 'running'])('is false while an execution is %s', async (held) => {
    holding([held])
    expect(await engine.isIdle(creds)).toEqual({ ok: true, value: false })
  })

  it.each([
    ['running until just before it is asked for by that name', ['running', 'running', 'waiting']],
    ['waiting until just before it is asked for by that name', ['waiting', 'running']],
  ])('does not lose an execution that moves between two questions (%s)', async (_what, states) => {
    holding(states)
    expect(await engine.isIdle(creds)).toEqual({ ok: true, value: false })
  })

  it('is false of a busy engine that refuses one of the words, and never true: n8n before 2.20 does not know `new`', async () => {
    const refusesNew = (running: unknown[]) =>
      respond((url) => (statusAsked(url) === 'new' ? json({ message: 'must be equal to one of the allowed values' }, 400) : json({ data: statusAsked(url) === 'running' ? running : [], nextCursor: null })))
    refusesNew([{ id: 7, workflowId: 1, status: 'running' }])
    expect(await engine.isIdle(creds)).toEqual({ ok: true, value: false })
    refusesNew([])
    const res = await engine.isIdle(creds)
    expect(!res.ok && res.error.kind).toBe('rejected')
  })

  it('leaves aside a run that only waits when it is told to, and no other: n8n keeps that one through a restart', async () => {
    holding(['waiting'])
    expect(await engine.isIdle(creds, { waitsAside: true })).toEqual({ ok: true, value: true })
    expect(calls.map((c) => statusAsked(c.url))).not.toContain('waiting')
    for (const held of ['new', 'running']) {
      holding([held])
      expect({ held, idle: await engine.isIdle(creds, { waitsAside: true }) }).toEqual({ held, idle: { ok: true, value: false } })
    }
    // a run that was queued as the first question came is running as the second does
    holding(['running', 'running'])
    expect(await engine.isIdle(creds, { waitsAside: true })).toEqual({ ok: true, value: false })
  })

  it('asks no second question of an engine whose answer never came: each would wait as long again', async () => {
    respond(() => new Response(new ReadableStream({ pull: (body) => body.error(new Error('cut off')) })))
    const res = await engine.isIdle(creds)
    expect(!res.ok && res.error.kind).toBe('unreachable')
    expect(new Set(calls.map((c) => statusAsked(c.url)))).toEqual(new Set(['new']))
  })

  it('is never a guess: an engine that does not answer one of the questions has not said it is idle', async () => {
    respond((url) => (statusAsked(url) === 'running' ? json({ message: 'boom' }, 500) : json({ data: [], nextCursor: null })))
    const res = await engine.isIdle(creds)
    expect(!res.ok && res.error.kind).toBe('rejected')
  })
})

describe('getWorkflow', () => {
  const definition = (nodes: unknown[], extra: Record<string, unknown> = {}) => ({
    id: 'Xy12',
    name: 'Orders',
    nodes,
    connections: { Hook: { main: [[{ node: 'Sheet', type: 'main', index: 0 }]] } },
    pinData: { Hook: [{ json: { email: 'customer@example.com' } }] },
    ...extra,
  })
  const hook = { name: 'Hook', type: 'n8n-nodes-base.webhook', parameters: { path: 'secret-path' }, webhookId: 'w-1' }
  const sheet = {
    name: 'Sheet',
    type: 'n8n-nodes-base.googleSheets',
    parameters: { documentId: 'doc-SECRET', headers: { Authorization: 'Bearer SECRET-TOKEN' } },
    credentials: { googleSheetsOAuth2Api: { id: 'cred-1', name: 'Shop account' } },
  }

  it('asks for the workflow without its pinned data, and keeps only names, types and links', async () => {
    respond(() => json(definition([hook, sheet])))
    const res = await engine.getWorkflow(creds, 'Xy12')
    expect(calls[0]?.url).toBe('https://n8n.example.com/api/v1/workflows/Xy12?excludePinnedData=true')
    expect(res).toEqual({
      ok: true,
      value: {
        steps: [
          { id: '0', name: 'Hook', type: 'Webhook', starts: true, disabled: false },
          { id: '1', name: 'Sheet', type: 'Google Sheets', starts: false, disabled: false },
        ],
        links: [{ from: '0', to: '1', kind: 'next', way: null, condition: null }],
        truncated: false,
      },
    })
    const text = JSON.stringify(res)
    for (const secret of ['secret-path', 'doc-SECRET', 'SECRET-TOKEN', 'cred-1', 'Shop account', 'customer@example.com']) {
      expect(text).not.toContain(secret)
    }
  })

  it('shows the published version a switched-on n8n 2.x workflow runs, not a later unpublished save', async () => {
    const published = { nodes: [hook], connections: {} }
    respond(() => json(definition([hook, sheet], { activeVersionId: 'v1', activeVersion: published })))
    const res = await engine.getWorkflow(creds, 'Xy12')
    expect(res.ok && res.value.steps.map((s) => s.name)).toEqual(['Hook'])
  })

  it('asks an n8n that does not know excludePinnedData once more without it, and still keeps none of the pinned data', async () => {
    respond((url) =>
      url.includes('excludePinnedData')
        ? json({ message: "Unknown query parameter 'excludePinnedData'" }, 400)
        : json(definition([hook, sheet])),
    )
    const res = await engine.getWorkflow(creds, 'Xy12')
    expect(calls.map((c) => c.url)).toEqual([
      'https://n8n.example.com/api/v1/workflows/Xy12?excludePinnedData=true',
      'https://n8n.example.com/api/v1/workflows/Xy12',
    ])
    expect(res.ok && res.value.steps.map((s) => s.name)).toEqual(['Hook', 'Sheet'])
    expect(JSON.stringify(res)).not.toContain('customer@example.com')
  })

  it('skips a node it cannot read instead of failing the workflow, and reports a missing workflow as n8n did', async () => {
    respond(() => json(definition([hook, { name: 'Broken' }, sheet])))
    const res = await engine.getWorkflow(creds, 'a/b')
    expect(calls[0]?.url).toBe('https://n8n.example.com/api/v1/workflows/a%2Fb?excludePinnedData=true')
    expect(res.ok && res.value.steps.map((s) => s.name)).toEqual(['Hook', 'Sheet'])

    respond(() => json({ message: 'Not Found' }, 404))
    expect(await engine.getWorkflow(creds, 'gone')).toEqual({ ok: false, error: { kind: 'rejected', status: 404, detail: 'Not Found' } })
  })
})

describe('answers past a ceiling (SEC-45)', () => {
  /** A list of `n` elements that each fail the schema — the shape that made zod keep one issue per element. */
  const wrong = (n: number) => Array.from({ length: n }, () => 0)

  it('refuses a page with more items than any engine sends, by the ceiling, not element by element', async () => {
    respond(() => json({ data: wrong(MAX_LIST_ITEMS + 1), nextCursor: null }))
    const res = await engine.listWorkflows(creds)
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(!res.ok && res.error.kind === 'malformed' && res.error.detail).toContain(String(MAX_LIST_ITEMS))
  })

  it('refuses a workflow with more nodes than the ceiling', async () => {
    const nodes = Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, i) => ({ name: `n${i}`, type: 'n8n-nodes-base.set' }))
    respond(() => json({ nodes, connections: {} }))
    const res = await engine.getWorkflow(creds, 'Xy12')
    expect(!res.ok && res.error.kind).toBe('malformed')
  })

  it('spends a moment, not seconds, on an answer just under 4 MB of wrong elements', async () => {
    // Just under `MAX_BODY_BYTES`, so the body is read and parsed rather than refused for its size.
    const body = `{"data":[${wrong(2_097_000).join(',')}],"nextCursor":null}`
    expect(body.length).toBeLessThan(MAX_BODY_BYTES)
    respond(() => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }))
    const started = performance.now()
    const res = await engine.listWorkflows(creds)
    expect(!res.ok && res.error.kind === 'malformed' && res.error.detail).toContain(String(MAX_LIST_ITEMS))
    // Under zod 3, or without the ceiling, this parse kept two million issues: 2–3 s and 0.5–1 GB.
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})

describe('installWorkflow / activation / removal', () => {
  it('posts the document with the given name and returns the new id as a string', async () => {
    respond(() => json({ id: 77, name: 'x' }))
    const res = await engine.installWorkflow(creds, { name: 'Lead capture', document: { nodes: [], connections: {} } })
    expect(res).toEqual({ ok: true, value: { workflowId: '77' } })
    expect(calls[0]?.init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ nodes: [], connections: {}, name: 'Lead capture' })
  })

  it('refuses a definition that is not an object without calling the engine', async () => {
    respond(() => json({}))
    const res = await engine.installWorkflow(creds, { name: 'x', document: 'nope' })
    expect(!res.ok && res.error.kind).toBe('malformed')
    expect(calls).toHaveLength(0)
  })

  it('activates, deactivates and deletes through the documented endpoints and accepts empty bodies', async () => {
    respond(() => new Response(null, { status: 204 }))
    expect(await engine.setWorkflowActive(creds, 'a b', true)).toEqual({ ok: true, value: undefined })
    expect(await engine.setWorkflowActive(creds, 'a b', false)).toEqual({ ok: true, value: undefined })
    expect(await engine.removeWorkflow(creds, 'a b')).toEqual({ ok: true, value: undefined })
    expect(calls.map((c) => `${c.init?.method} ${c.url}`)).toEqual([
      'POST https://n8n.example.com/api/v1/workflows/a%20b/activate',
      'POST https://n8n.example.com/api/v1/workflows/a%20b/deactivate',
      'DELETE https://n8n.example.com/api/v1/workflows/a%20b',
    ])
  })
})

describe('internals', () => {
  it('maps every n8n status it knows and falls back on finished', () => {
    expect(_internal.mapRunStatus('crashed', null)).toBe('failed')
    // a status is remote input: an inherited property name must not read as a mapping
    expect(_internal.mapRunStatus('constructor', null)).toBe('queued')
    expect(_internal.mapRunStatus('toString', true)).toBe('succeeded')
    expect(_internal.mapRunStatus('new', null)).toBe('queued')
    expect(_internal.mapRunStatus(undefined, true)).toBe('succeeded')
    expect(_internal.mapRunStatus(undefined, false)).toBe('running')
    expect(_internal.mapRunStatus(undefined, undefined)).toBe('queued')
  })

  it('builds the API URL without doubling slashes', () => {
    expect(_internal.apiUrl('https://n8n.example.com/', '/workflows')).toBe('https://n8n.example.com/api/v1/workflows')
    expect(_internal.apiUrl('https://host/sub/', '/x')).toBe('https://host/sub/api/v1/x')
    expect(_internal.apiUrl('not a url', '/x')).toBeNull()
  })

  it('keeps the path of a base URL and drops what cannot sit in front of /api/v1', () => {
    expect(_internal.resolveBaseUrl('https://n8n.example.com/')).toEqual({ ok: true, baseUrl: 'https://n8n.example.com' })
    expect(_internal.resolveBaseUrl(' https://host/n8n/?tab=1#x ')).toEqual({ ok: true, baseUrl: 'https://host/n8n' })
    expect(_internal.resolveBaseUrl('https://user:secret@host/')).toEqual({ ok: true, baseUrl: 'https://host' })
    expect(_internal.resolveBaseUrl('ftp://host')).toEqual({ ok: false, reason: 'notHttp' })
    expect(_internal.resolveBaseUrl('not a url')).toEqual({ ok: false, reason: 'notHttp' })
  })
})

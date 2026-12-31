import { createHmac } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import type { MemberRole } from '@/lib/org/types'
import { STRETCH_MAX_BYTES } from '@/lib/templates/content-repost/source-file'
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase'

/**
 * A run's own file, sent in stretches by a member who may start runs (ADR-173, YT-4): an in-memory Supabase plays
 * the database and a fake `fetch` plays the engine's doors. What is promised: only a run of the caller's
 * organisation whose video YouTube said its channel owns takes a file, and only while it works; a stretch passes
 * to the engine as its bytes with a token, never a key; and what is not a stretch never reaches the engine.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const CONN = '22222222-2222-4222-8222-222222222222'
const INSTALL = '66666666-6666-4666-8666-666666666666'
const RUN = '77777777-7777-4777-8777-777777777777'
const FOREIGN_RUN = '77777777-7777-4777-8777-000000000001'
const LINK_RUN = '77777777-7777-4777-8777-000000000002'
const ENDED_RUN = '77777777-7777-4777-8777-000000000003'
const STORED_HOST = 'https://n8n.shop.example.com'
const WEBHOOK_SECRET = 'the shop webhook secret'
const RUN_KEY = createHmac('sha256', WEBHOOK_SECRET).update('uwu content-repost run key v1').digest('hex')

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'member' as MemberRole,
  told: [] as { where: string; level: string; tags: Record<string, string> }[],
  lines: [] as string[],
  published: [] as { orgId: string; topic: string }[],
}))

vi.mock('@/lib/live/publish', () => ({
  publishLive: async (orgId: string, topic: string) => {
    state.published.push({ orgId, topic })
  },
}))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (where: string, line: string, level: string, tags: Record<string, string> = {}) => {
    state.told.push({ where, level, tags })
    state.lines.push(line)
  },
}))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}))
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}))

const { GET, POST } = await import('./route')

type Call = { url: string; init: RequestInit | undefined }
let calls: Call[]

function engineAnswers(handler: () => Response): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, init })
    return Promise.resolve(handler())
  })
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const params = (run: string) => ({ params: Promise.resolve({ run }) })
const send = (run: string, query: string, bytes: Uint8Array, headers: Record<string, string> = {}): Promise<Response> =>
  POST(
    new Request(`https://dashboard.shop.example.com/api/clips/${run}/source${query}`, {
      method: 'POST',
      body: bytes,
      headers: { 'content-length': String(bytes.byteLength), ...headers },
    }),
    params(run),
  )
const ask = (run: string, headers: Record<string, string> = {}): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/clips/${run}/source`, { headers }), params(run))

const OWNER = {
  videoId: 'dQw4w9WgXcQ',
  channelId: 'UC' + 'a'.repeat(22),
  fileName: 'episode-12.mp4',
  fileSizeBytes: 10,
  durationMs: 1_812_345,
  publishedAt: '2026-12-01T10:00:00.000Z',
  privacyStatus: 'public',
}
const request = (owner: object | null = OWNER): Row => ({
  v: 1,
  source: 'youtube',
  videoId: 'dQw4w9WgXcQ',
  title: null,
  channel: null,
  quality: 'max',
  count: 3,
  destinations: [],
  ...(owner ? { owner } : {}),
})
const run = (overrides: Row = {}): Row => ({
  id: RUN,
  org_id: ORG,
  connection_id: CONN,
  install_id: INSTALL,
  engine_run_id: '1385',
  engine_workflow_id: 'uwuContentRepost',
  status: 'running',
  progress: null,
  request: request(),
  ...overrides,
})

beforeEach(() => {
  _clearRateLimits()
  calls = []
  state.told = []
  state.lines = []
  state.published = []
  state.role = 'member'
  state.db = fakeDatabase()
  state.db.tables.engine_connections = [
    { id: CONN, org_id: ORG, engine: 'n8n', base_url: STORED_HOST, api_key_ciphertext: 'sealed(the-shop-key)', webhook_secret_ciphertext: `sealed(${WEBHOOK_SECRET})` },
  ]
  state.db.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active' }]
  state.db.tables.workflow_runs = [
    run(),
    run({ id: FOREIGN_RUN, org_id: OTHER_ORG, engine_run_id: '1386' }),
    run({ id: LINK_RUN, engine_run_id: '1387', request: request(null) }),
    run({ id: ENDED_RUN, engine_run_id: '1388', status: 'failed' }),
  ]
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('POST /api/clips/[run]/source', () => {
  it('hands a stretch to the engine as its bytes, for the run’s own id, with a token and never a key', async () => {
    engineAnswers(() => json({ received: 4, total: 10, complete: false }))
    const res = await send(RUN, '?offset=0&total=10', new Uint8Array([1, 2, 3, 4]))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: 4, total: 10, complete: false })
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(`${STORED_HOST}/webhook/uwu/content-repost/source?runId=1385&offset=0&total=10`)
    expect(calls[0]?.init?.body).toEqual(new Uint8Array([1, 2, 3, 4]))
    const headers = (calls[0]?.init?.headers ?? {}) as Record<string, string>
    expect(JSON.stringify(headers)).not.toContain('the-shop-key')
    const [head = '', body = '', signature = ''] = (headers.authorization ?? '').replace(/^Bearer /, '').split('.')
    expect(createHmac('sha256', RUN_KEY).update(`${head}.${body}`).digest('base64url')).toBe(signature)
  })

  it('takes a file only for a run of the organisation that waits for its owner’s file', async () => {
    engineAnswers(() => json({ received: 4, total: 10, complete: false }))
    expect((await send(FOREIGN_RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(404)
    expect((await send(LINK_RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(404)
    expect((await send(ENDED_RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(409)
    expect((await send('not-a-run', '?offset=0&total=10', new Uint8Array(4))).status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  it('takes nothing from a role that may not start runs', async () => {
    state.role = 'viewer'
    engineAnswers(() => json({ received: 4, total: 10, complete: false }))
    expect((await send(RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(403)
    expect(calls).toHaveLength(0)
  })

  it('sends nothing that is not a stretch: a place outside the file, a body of another length, or too large a one', async () => {
    engineAnswers(() => json({ received: 4, total: 10, complete: false }))
    for (const query of ['', '?offset=0', '?offset=8&total=10', '?offset=x&total=10', '?offset=0&total=10&offset=4']) {
      expect((await send(RUN, query, new Uint8Array(4))).status, query).toBe(400)
    }
    expect((await send(RUN, '?offset=0&total=10', new Uint8Array(4), { 'content-length': '3' })).status).toBe(400)
    const big = STRETCH_MAX_BYTES + 1
    expect((await send(RUN, `?offset=0&total=${big * 2}`, new Uint8Array(1), { 'content-length': String(big) })).status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  it('passes on what the media service said of a stretch it would not take, by its status', async () => {
    for (const [status, answer] of [[409, 409], [507, 507], [500, 502]] as const) {
      engineAnswers(() => json({ error: 'x' }, status))
      expect((await send(RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(answer)
    }
  })

  it('tells the tracker of a stretch the person will feel stopped, never of a conflict the page resolves itself', async () => {
    for (const status of [409, 507, 500]) {
      engineAnswers(() => json({ error: 'x' }, status))
      await send(RUN, '?offset=0&total=10', new Uint8Array(4))
    }
    expect(state.told).toEqual([
      { where: 'source.stretch', level: 'warning', tags: { kind: 'rejected', status: '507' } },
      { where: 'source.stretch', level: 'error', tags: { kind: 'rejected', status: '500' } },
    ])
  })
})

describe('who may ask of a run’s file', () => {
  const BYTES = new Uint8Array(10)

  beforeEach(() => engineAnswers(() => json({ received: 10, total: 10, complete: true })))

  it('answers the dashboard’s own page, and a browser that does not say which page asked', async () => {
    const own: Record<string, string>[] = [{ 'sec-fetch-site': 'same-origin' }, {}]
    for (const headers of own) {
      expect((await send(RUN, '?offset=0&total=10', BYTES, headers)).status).toBe(200)
      expect((await ask(RUN, headers)).status).toBe(200)
    }
  })

  it('refuses a page of any other origin before anything is asked of the engine or kept with the run', async () => {
    const before = structuredClone(state.db.tables.workflow_runs)
    for (const site of ['same-site', 'cross-site', 'none']) {
      const headers = { 'sec-fetch-site': site }
      for (const res of [await send(RUN, '?offset=0&total=10', BYTES, headers), await ask(RUN, headers)]) {
        expect([res.status, res.headers.get('cache-control')], site).toEqual([403, 'private, no-store'])
      }
    }
    expect(calls).toHaveLength(0)
    expect(state.published).toEqual([])
    expect(state.db.tables.workflow_runs).toEqual(before)
  })
})

describe('a run started on a file', () => {
  const started = (more: Row): void => {
    state.db.tables.workflow_runs = [run({ request: { ...request(), ...more } })]
  }

  it.each([{ ready: true }, { fromGoogle: true }])('takes no upload for a run whose video the server holds already or Google hands over: %o', async (more) => {
    started(more)
    engineAnswers(() => json({ received: 4, total: 10, complete: false }))
    expect((await send(RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('takes only an upload of the very size of the file the run was started on', async () => {
    started({ file: { name: 'talk.mp4', sizeBytes: 10 } })
    engineAnswers(() => json({ received: 4, total: 10, complete: false }))
    for (const total of [9, 11]) {
      expect((await send(RUN, `?offset=0&total=${total}`, new Uint8Array(4))).status, `total ${total}`).toBe(400)
    }
    expect(calls).toHaveLength(0)
    expect((await send(RUN, '?offset=0&total=10', new Uint8Array(4))).status).toBe(200)
    expect(calls).toHaveLength(1)
  })
})

describe('a run whose file arrived whole', () => {
  const whole = { received: 10, total: 10, complete: true }
  const part = { received: 8, total: 10, complete: false }
  const writes = () => queriesBy(state.db, 'admin').filter((query) => query.op !== 'select')
  const storedRequest = (id: string) => state.db.tables.workflow_runs?.find((row) => row.id === id)?.request

  it('is told so once, in its organization’s row alone, and the pages are told the runs changed', async () => {
    engineAnswers(() => json(whole))
    for (let sent = 0; sent < 2; sent += 1) {
      const res = await send(RUN, '?offset=6&total=10', new Uint8Array(4))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(whole)
    }
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ table: 'workflow_runs', op: 'update', values: { request: { ...request(), fileWhole: true } } })
    expect(writes()[0]?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', RUN],
      ['request->>owner', 'not.is', null],
    ])
    expect(storedRequest(RUN)).toEqual({ ...request(), fileWhole: true })
    expect(storedRequest(FOREIGN_RUN)).toEqual(request())
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }])
  })

  it('never gives back what a Disconnect forgot while the last stretch was on its way', async () => {
    const forgotten = { ...request(null), title: null, channel: null }
    engineAnswers(() => {
      state.db.tables.workflow_runs = [run({ request: forgotten })]
      return json(whole)
    })
    expect((await send(RUN, '?offset=6&total=10', new Uint8Array(4))).status).toBe(200)
    expect(storedRequest(RUN)).toEqual(forgotten)
  })

  it('is told nothing while bytes are still to come', async () => {
    engineAnswers(() => json(part))
    await send(RUN, '?offset=0&total=10', new Uint8Array(4))
    await ask(RUN)
    expect(writes()).toHaveLength(0)
    expect(state.published).toEqual([])
  })

  it('is told so when a question finds the file whole, as after an answer that was lost', async () => {
    engineAnswers(() => json(whole))
    expect((await ask(RUN)).status).toBe(200)
    expect(storedRequest(RUN)).toMatchObject({ fileWhole: true })
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }])
  })

  it('still answers the engine’s numbers when the run cannot keep it, and tells of it', async () => {
    state.db.failures['workflow_runs:update'] = { code: '23514', message: 'new row violates a check constraint' }
    engineAnswers(() => json(whole))
    const res = await send(RUN, '?offset=6&total=10', new Uint8Array(4))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(whole)
    expect(state.published).toEqual([])
    expect(state.told).toEqual([{ where: 'source.whole', level: 'error', tags: {} }])
    expect(state.lines).toEqual([expect.stringContaining('23514')])
  })
})

describe('GET /api/clips/[run]/source', () => {
  it('says how much of the run’s file came in, so an upload that was cut goes on from there', async () => {
    engineAnswers(() => json({ received: 8, total: 10, complete: false }))
    const res = await ask(RUN)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: 8, total: 10, complete: false })
    expect(calls[0]?.url).toBe(`${STORED_HOST}/webhook/uwu/content-repost/source/state`)
  })

  it('says nothing came in yet for a run whose file the engine has none of', async () => {
    engineAnswers(() => json({ error: 'not-found' }, 404))
    const res = await ask(RUN)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: 0, total: null, complete: false })
  })

  it('says nothing of the file when the workflow is switched off, whose missing door is a 404 as well', async () => {
    engineAnswers(() => json({ code: 404, message: 'The requested webhook "POST uwu/content-repost/source/state" is not registered.' }, 404))
    expect((await ask(RUN)).status).toBe(404)
  })

  it('answers for no other organisation’s run', async () => {
    engineAnswers(() => json({ received: 8, total: 10, complete: false }))
    expect((await ask(FOREIGN_RUN)).status).toBe(404)
    expect(calls).toHaveLength(0)
  })
})

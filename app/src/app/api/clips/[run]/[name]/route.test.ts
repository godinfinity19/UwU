import { createHmac } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import type { MemberRole } from '@/lib/org/types'
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase'

/**
 * One clip of a run, streamed to a member of the run's organisation: an in-memory Supabase plays the database
 * and a fake `fetch` plays the engine's clip door. What is promised: a name is a clip or its poster or nothing,
 * a run of another organisation is not there, the engine is asked with a token and never a key, and nothing
 * the engine said of the file is passed on but its length, so its type is always the one the name says.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const CONN = '22222222-2222-4222-8222-222222222222'
const INSTALL = '66666666-6666-4666-8666-666666666666'
const RUN = '77777777-7777-4777-8777-777777777777'
const FOREIGN_RUN = '77777777-7777-4777-8777-000000000001'
const UNLINKED_RUN = '77777777-7777-4777-8777-000000000002'
const CHECK_RUN = '77777777-7777-4777-8777-000000000003'
const STORED_HOST = 'https://n8n.shop.example.com'
const API_KEY = 'the-shop-key' // made up: the secret gate reads a longer, random-looking value as a real key
const WEBHOOK_SECRET = 'the shop webhook secret'
const RUN_KEY = createHmac('sha256', WEBHOOK_SECRET).update('uwu content-repost run key v1').digest('hex')

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'viewer' as MemberRole }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}))
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}))

const { GET } = await import('./route')

type Call = { url: string; init: RequestInit | undefined }
let calls: Call[]

function engineAnswers(handler: () => Response): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return Promise.resolve(handler())
  })
}

const video = (headers: Record<string, string> = {}): Response =>
  new Response(new Uint8Array([0, 0, 0, 24, 102, 116]), { headers: { 'content-type': 'video/mp4', 'content-length': '6', ...headers } })

const ask = (run: string, name: string, query = ''): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/clips/${run}/${name}${query}`), { params: Promise.resolve({ run, name }) })

const run = (overrides: Row = {}): Row => ({
  id: RUN,
  org_id: ORG,
  connection_id: CONN,
  install_id: INSTALL,
  engine_run_id: '42',
  engine_workflow_id: 'uwuContentRepost',
  status: 'succeeded',
  finished_at: '2026-11-13T10:21:00+00:00',
  progress: null,
  ...overrides,
})

beforeEach(() => {
  _clearRateLimits()
  calls = []
  state.role = 'viewer'
  state.db = fakeDatabase()
  state.db.tables.engine_connections = [
    {
      id: CONN,
      org_id: ORG,
      engine: 'n8n',
      base_url: STORED_HOST,
      api_key_ciphertext: `sealed(${API_KEY})`,
      webhook_secret_ciphertext: `sealed(${WEBHOOK_SECRET})`,
    },
  ]
  state.db.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active' }]
  state.db.tables.workflow_runs = [
    run(),
    run({ id: FOREIGN_RUN, org_id: OTHER_ORG, engine_run_id: '43' }),
    run({ id: UNLINKED_RUN, install_id: null, engine_run_id: '44' }),
    // a server check goes through the same engine workflow, so it is linked to the clips install too
    run({
      id: CHECK_RUN,
      engine_run_id: '45',
      progress: { seq: 6, receivedAt: '2026-11-13T10:00:30.000Z', floor: 1, stages: [{ id: 'tools', expected: 2, state: 'done', elapsed: 1 }] },
    }),
  ]
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('GET /api/clips/[run]/[name]', () => {
  it('streams a clip to any member of its organisation, with only the headers it chooses', async () => {
    engineAnswers(() => video({ 'set-cookie': 'engine=1', 'cache-control': 'public, max-age=86400', 'x-powered-by': 'n8n' }))
    const res = await ask(RUN, 'clip-2.mp4')

    expect(res.status).toBe(200)
    expect([...res.headers.keys()].sort()).toEqual(['cache-control', 'content-length', 'content-type'])
    expect(res.headers.get('content-type')).toBe('video/mp4')
    expect(res.headers.get('content-length')).toBe('6')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([0, 0, 0, 24, 102, 116]))
  })

  it('asks the engine’s clip door for the run’s own id and the name, with a token and never a key', async () => {
    engineAnswers(() => video())
    await ask(RUN, 'clip-2.mp4')

    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(`${STORED_HOST}/webhook/uwu/content-repost/clip`)
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ runId: '42', name: 'clip-2.mp4' })
    const headers = (calls[0]?.init?.headers ?? {}) as Record<string, string>
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('x-n8n-api-key')
    expect(JSON.stringify(calls[0]?.init ?? {})).not.toContain(API_KEY)
    const [header, claims, signature] = (headers.authorization ?? '').replace(/^Bearer /, '').split('.')
    expect(signature).toBe(createHmac('sha256', RUN_KEY).update(`${header}.${claims}`).digest('base64url'))
  })

  it('hands the clip over as a file to save when asked to', async () => {
    engineAnswers(() => video())
    const res = await ask(RUN, 'clip-3.mp4', '?download=1')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="clip-3.mp4"')
  })

  it('serves a poster as a picture, with no length when the engine named none', async () => {
    engineAnswers(() => new Response(new Uint8Array([255, 216, 255]), { headers: { 'content-type': 'image/jpeg' } }))
    const res = await ask(RUN, 'clip-1.jpg')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.has('content-length')).toBe(false)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([255, 216, 255]))
  })

  it('answers 404 for any other name before anything is read or asked', async () => {
    engineAnswers(() => video())
    for (const name of ['clip-0.mp4', 'clip-10.mp4', 'clip-1.mkv', 'clip-1.mp4.html', 'run.json', '..%2Fclip-1.mp4']) {
      expect((await ask(RUN, name)).status).toBe(404)
    }
    expect(state.db.queries).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  it('answers 404 for a run of another organisation, of another workflow, a server check, or an id that is not one', async () => {
    engineAnswers(() => video())
    for (const id of [FOREIGN_RUN, UNLINKED_RUN, CHECK_RUN, '42', 'not-a-run']) {
      expect((await ask(id, 'clip-1.mp4')).status).toBe(404)
    }
    expect(calls).toHaveLength(0)
  })

  it('answers 401 to someone signed out, before anything is read', async () => {
    state.db.user = null
    engineAnswers(() => video())
    expect((await ask(RUN, 'clip-1.mp4')).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('answers 404 for a clip the engine did not find, and 502 when it fails or answers another kind of file', async () => {
    engineAnswers(() => new Response(JSON.stringify({ error: 'not-found' }), { status: 404 }))
    expect((await ask(RUN, 'clip-5.mp4')).status).toBe(404)

    for (const answer of [
      () => new Response('<script>alert(1)</script>', { headers: { 'content-type': 'text/html' } }),
      () => new Response(JSON.stringify({ message: 'Authorization data is wrong!' }), { status: 403 }),
      () => new Response(JSON.stringify({ message: 'Error in workflow' }), { status: 500 }),
      () => video({ 'content-length': String(300 * 1024 * 1024) }),
    ]) {
      engineAnswers(answer)
      const res = await ask(RUN, 'clip-1.mp4')
      expect(res.status).toBe(502)
      expect(res.body).toBeNull()
    }
  })

  it('answers 429 past the engine calls one person may start in a minute', async () => {
    engineAnswers(() => video())
    for (let call = 0; call < 30; call += 1) expect((await ask(RUN, 'clip-1.mp4')).status).toBe(200)
    expect((await ask(RUN, 'clip-1.mp4')).status).toBe(429)
    expect(calls).toHaveLength(30)
  })
})

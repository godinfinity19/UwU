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

const ask = (run: string, name: string, query = '', headers: Record<string, string> = {}): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/clips/${run}/${name}${query}`, { headers }), { params: Promise.resolve({ run, name }) })

/** A small copy of ten bytes, 0 to 9, as the engine would answer it. */
const TEN = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
const small = (headers: Record<string, string> = {}): Response =>
  new Response(TEN.slice(), { headers: { 'content-type': 'video/mp4', 'content-length': '10', ...headers } })
const bytesOf = async (res: Response): Promise<number[]> => [...new Uint8Array(await res.arrayBuffer())]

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

  it('hands out a stories run’s burned stories once a burn of its hook lines succeeded, under the same names', async () => {
    const burn = (id: string, engineRunId: string, status: string, startedAt: string, overrides: Row = {}): Row =>
      run({ id, engine_run_id: engineRunId, status, started_at: startedAt, request: { v: 1, hooksOf: RUN, written: 1, plain: 0 }, ...overrides })
    state.db.tables.workflow_runs?.push(
      burn('a1a1a1a1-0000-4000-8000-000000000001', '50', 'succeeded', '2026-11-28T10:00:00Z'),
      // a newer burn that failed, one still working, and another organisation's are not this run's stories
      burn('a1a1a1a1-0000-4000-8000-000000000002', '51', 'failed', '2026-11-28T11:00:00Z'),
      burn('a1a1a1a1-0000-4000-8000-000000000003', '52', 'running', '2026-11-28T12:00:00Z'),
      burn('a1a1a1a1-0000-4000-8000-000000000004', '53', 'succeeded', '2026-11-28T13:00:00Z', { org_id: OTHER_ORG }),
    )
    engineAnswers(() => video())
    await ask(RUN, 'clip-2.mp4')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ runId: '50', name: 'clip-2.mp4' })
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

  it('serves a clip’s small copy whole, and says it can be asked for in parts', async () => {
    engineAnswers(() => small())
    const res = await ask(RUN, 'clip-2-preview.mp4')

    expect(res.status).toBe(200)
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ runId: '42', name: 'clip-2-preview.mp4' })
    expect([...res.headers.keys()].sort()).toEqual(['accept-ranges', 'cache-control', 'content-length', 'content-type'])
    expect(res.headers.get('accept-ranges')).toBe('bytes')
    expect(res.headers.get('content-type')).toBe('video/mp4')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await bytesOf(res)).toEqual([...TEN])
  })

  it('answers a part of a small copy with that part: a player on an iPhone plays nothing it cannot ask for in parts', async () => {
    const parts: Array<[string, number[], string]> = [
      ['bytes=0-1', [0, 1], 'bytes 0-1/10'],
      ['bytes=4-', [4, 5, 6, 7, 8, 9], 'bytes 4-9/10'],
      ['bytes=-3', [7, 8, 9], 'bytes 7-9/10'],
      ['bytes=8-200', [8, 9], 'bytes 8-9/10'],
      ['bytes=0-9', [...TEN], 'bytes 0-9/10'],
    ]
    for (const [range, bytes, said] of parts) {
      engineAnswers(() => small())
      const res = await ask(RUN, 'clip-2-preview.mp4', '', { range })
      expect(res.status, range).toBe(206)
      expect(res.headers.get('content-range'), range).toBe(said)
      expect(res.headers.get('content-length'), range).toBe(String(bytes.length))
      expect(res.headers.get('accept-ranges')).toBe('bytes')
      expect(res.headers.get('content-type')).toBe('video/mp4')
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      expect(await bytesOf(res), range).toEqual(bytes)
    }
  })

  it('answers 416 for a part past the small copy’s end, and the whole of it for a range it does not read', async () => {
    for (const range of ['bytes=10-', 'bytes=25-30', 'bytes=-0']) {
      engineAnswers(() => small())
      const res = await ask(RUN, 'clip-2-preview.mp4', '', { range })
      expect(res.status, range).toBe(416)
      expect(res.headers.get('content-range'), range).toBe('bytes */10')
      expect(res.body).toBeNull()
    }
    for (const range of ['bytes=0-1,4-5', 'bytes=5-2', 'items=0-1', 'bytes=a-b', 'bytes=', 'bytes=1-2-3']) {
      engineAnswers(() => small())
      const res = await ask(RUN, 'clip-2-preview.mp4', '', { range })
      expect(res.status, range).toBe(200)
      expect(await bytesOf(res), range).toEqual([...TEN])
    }
  })

  it('holds no small copy the engine says is larger than one: it is passed on whole, as a stream', async () => {
    engineAnswers(() => new Response(TEN.slice(), { headers: { 'content-type': 'video/mp4', 'content-length': String(40 * 1024 * 1024) } }))
    const res = await ask(RUN, 'clip-2-preview.mp4', '', { range: 'bytes=0-1' })
    expect(res.status).toBe(200)
    expect(res.headers.has('content-range')).toBe(false)
    expect(res.headers.has('accept-ranges')).toBe(false)
    expect(await bytesOf(res)).toEqual([...TEN])
  })

  it('reads a small copy the engine sent with no length, and answers it in parts (BUG-30: n8n 2.x never says one)', async () => {
    // no length at all, as n8n 2.x streams it, and an empty one
    const shapes: Array<Record<string, string>> = [{ 'content-type': 'video/mp4' }, { 'content-type': 'video/mp4', 'content-length': '' }]
    for (const headers of shapes) {
      engineAnswers(() => new Response(TEN.slice(), { headers }))
      const part = await ask(RUN, 'clip-2-preview.mp4', '', { range: 'bytes=0-1' })
      expect(part.status).toBe(206)
      expect(part.headers.get('content-range')).toBe('bytes 0-1/10')
      expect(part.headers.get('content-length')).toBe('2')
      expect(part.headers.get('accept-ranges')).toBe('bytes')
      expect(await bytesOf(part)).toEqual([0, 1])

      engineAnswers(() => new Response(TEN.slice(), { headers }))
      const whole = await ask(RUN, 'clip-2-preview.mp4')
      expect(whole.status).toBe(200)
      expect(whole.headers.get('content-length')).toBe('10')
      expect(whole.headers.get('accept-ranges')).toBe('bytes')
      expect(await bytesOf(whole)).toEqual([...TEN])

      engineAnswers(() => new Response(TEN.slice(), { headers }))
      const past = await ask(RUN, 'clip-2-preview.mp4', '', { range: 'bytes=10-' })
      expect(past.status).toBe(416)
      expect(past.headers.get('content-range')).toBe('bytes */10')
    }
  })

  it('passes on whole, as a stream, a small copy with no length that turns out larger than one is held', async () => {
    const MEGABYTE = 1024 * 1024
    const CHUNKS = 21
    engineAnswers(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (let n = 0; n < CHUNKS; n += 1) controller.enqueue(new Uint8Array(MEGABYTE).fill(n))
              controller.close()
            },
          }),
          { headers: { 'content-type': 'video/mp4' } },
        ),
    )
    const res = await ask(RUN, 'clip-2-preview.mp4', '', { range: 'bytes=0-1' })
    expect(res.status).toBe(200)
    expect(res.headers.has('accept-ranges')).toBe(false)
    expect(res.headers.has('content-length')).toBe(false)
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(bytes.byteLength).toBe(CHUNKS * MEGABYTE)
    expect([bytes[0], bytes[MEGABYTE], bytes[20 * MEGABYTE], bytes[bytes.byteLength - 1]]).toEqual([0, 1, 20, 20])
  })

  it('answers 502 for a small copy with no length whose stream breaks before its end', async () => {
    engineAnswers(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(TEN.slice(0, 4))
              controller.error(new Error('the engine went away'))
            },
          }),
          { headers: { 'content-type': 'video/mp4' } },
        ),
    )
    const res = await ask(RUN, 'clip-2-preview.mp4', '', { range: 'bytes=0-1' })
    expect(res.status).toBe(502)
  })

  it('answers 502 for a small copy that is not the length the engine said', async () => {
    engineAnswers(() => new Response(TEN.slice(0, 6), { headers: { 'content-type': 'video/mp4', 'content-length': '10' } }))
    const res = await ask(RUN, 'clip-2-preview.mp4', '', { range: 'bytes=0-1' })
    expect(res.status).toBe(502)
    expect(res.body).toBeNull()
  })

  it('answers the clip itself whole whatever part is asked for: sixty megabytes are never held here', async () => {
    engineAnswers(() => video())
    const res = await ask(RUN, 'clip-2.mp4', '', { range: 'bytes=0-1' })
    expect(res.status).toBe(200)
    expect(res.headers.has('accept-ranges')).toBe(false)
    expect(res.headers.has('content-range')).toBe(false)
    expect(await bytesOf(res)).toEqual([0, 0, 0, 24, 102, 116])
  })

  it('answers 404 for any other name before anything is read or asked', async () => {
    engineAnswers(() => video())
    for (const name of ['clip-0.mp4', 'clip-10.mp4', 'clip-1.mkv', 'clip-1.mp4.html', 'run.json', '..%2Fclip-1.mp4', 'clip-1-preview.jpg', 'clip-0-preview.mp4']) {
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

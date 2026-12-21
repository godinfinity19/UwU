import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createSupabaseAdminClient } from './admin'
import { IDEMPOTENT, supabaseFetch } from './fetch'
import { createSupabaseServerClient } from './server'

/**
 * Tested through the two clients the product reaches Supabase with, the real supabase-js over a fake network: what
 * is asserted is how many times each kind of request leaves when the network fails, since that is what a second
 * insert, a second order or a page held for half a minute comes from (W-230, ADR-193).
 */

const { reported } = vi.hoisted(() => ({ reported: vi.fn() }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: reported }))
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }) }))

const SUPABASE = 'https://project.supabase.co'
const ORG = '0b0c0d0e-0000-4000-8000-000000000001'

type Sent = { readonly method: string; readonly path: string; readonly headers: Headers }
let sent: Sent[]

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const user = { id: 'u-1', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-21T00:00:00Z' }

/** What Supabase answers a request that arrived: an empty read, a stored write, a function's value, a user, a key. */
function answerFor(path: string, method: string): Response {
  if (path.startsWith('/rest/v1/rpc/')) return json([{ verdict: 'dispatch' }])
  if (path.startsWith('/rest/v1/')) return method === 'GET' ? json([]) : new Response(null, { status: 201 })
  if (path === '/auth/v1/user') return json(user)
  return json({ Key: 'covers/o/p.jpg', Id: 'id-1' })
}

/** A network that loses the answer to each of the first `lost` requests after it arrived, or every request while `down`. */
function network({ lost = 0, down = false }: { lost?: number; down?: boolean }): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    sent.push({ method, path: url.pathname, headers: new Headers(init?.headers) })
    if (down || sent.length <= lost) throw new TypeError('fetch failed')
    return answerFor(url.pathname, method)
  })
}

/** A request run to its end, the clock moved past every wait the clients take between tries. */
async function settle<T>(request: PromiseLike<T>): Promise<T> {
  vi.useFakeTimers()
  try {
    const done = Promise.resolve(request)
    await vi.runAllTimersAsync()
    return await done
  } finally {
    vi.useRealTimers()
  }
}

const sentAs = (method: string) => sent.filter((request) => request.method === method)

beforeAll(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-key')
})
beforeEach(() => {
  sent = []
  reported.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a write the network lost', () => {
  it('is sent once, and its failure is handed to the caller: it may have been carried out', async () => {
    network({ lost: 1 })
    const { error } = await settle(createSupabaseAdminClient().from('workflow_runs').insert({ id: 'r-1' }))
    expect(sentAs('POST')).toHaveLength(1)
    expect(error).not.toBeNull()
  })

  it('is sent once when it calls a database function, since a function may write', async () => {
    network({ lost: 1 })
    const { error } = await settle(createSupabaseAdminClient().rpc('provision_org', { p_name: 'Acme', p_slug: 'acme', p_owner: 'u-1' }))
    expect(sent).toHaveLength(1)
    expect(error).not.toBeNull()
  })

  it('is sent once from the person’s own client too', async () => {
    network({ lost: 1 })
    const db = await createSupabaseServerClient()
    const { error } = await settle(db.from('workflow_runs').update({ status: 'failed' }).eq('id', 'r-1'))
    expect(sentAs('PATCH')).toHaveLength(1)
    expect(error).not.toBeNull()
  })

  it('is sent again when its caller marked it idempotent, and the mark never leaves the Worker', async () => {
    network({ lost: 1 })
    const receipt = createSupabaseAdminClient()
      .rpc('ops_dispatch_once', { p_server: 's-1', p_generation: 1, p_kind: 'create', p_attempt: 1 })
      .setHeader(IDEMPOTENT.header, IDEMPOTENT.value)
    const { data, error } = await settle(receipt)
    expect(error).toBeNull()
    expect(data).toEqual([{ verdict: 'dispatch' }])
    expect(sent).toHaveLength(2)
    expect(sent.map((request) => request.headers.has(IDEMPOTENT.header))).toEqual([false, false])
  })

  it('is sent again as a marked upload, and once unmarked', async () => {
    const covers = () => createSupabaseAdminClient().storage.from('covers')
    network({ lost: 1 })
    const marked = await settle(covers().upload('o/p.jpg', new Uint8Array([1]), { contentType: 'image/jpeg', upsert: true, headers: { [IDEMPOTENT.header]: IDEMPOTENT.value } }))
    expect(marked.error).toBeNull()
    expect(sent).toHaveLength(2)

    sent = []
    network({ lost: 1 })
    const unmarked = await settle(covers().upload('o/p.jpg', new Uint8Array([1]), { contentType: 'image/jpeg', upsert: true }))
    expect(unmarked.error).not.toBeNull()
    expect(sent).toHaveLength(1)
  })
})

describe('a read the network lost', () => {
  it('is asked of the database again by postgrest-js alone: four tries at most while the network is down', async () => {
    network({ down: true })
    const { error } = await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    expect(error).not.toBeNull()
    expect(sentAs('GET')).toHaveLength(4)
  })

  it('is answered once the network is back', async () => {
    network({ lost: 1 })
    const { data, error } = await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    expect(error).toBeNull()
    expect(data).toEqual([])
    expect(sentAs('GET')).toHaveLength(2)
  })

  it('is asked of the database by postgrest-js alone when a caller marks it too, and the mark never leaves', async () => {
    network({ down: true })
    const read = createSupabaseAdminClient().from('workflow_runs').select('id').eq('org_id', ORG).setHeader(IDEMPOTENT.header, IDEMPOTENT.value)
    const { error } = await settle(read)
    expect(error).not.toBeNull()
    expect(sentAs('GET')).toHaveLength(4)
    expect(sent.some((request) => request.headers.has(IDEMPOTENT.header))).toBe(false)
  })

  it('is asked of Auth again, which no library asks again', async () => {
    network({ lost: 1 })
    const { data, error } = await settle(createSupabaseAdminClient().auth.getUser('header.payload.signature'))
    expect(error).toBeNull()
    expect(data.user?.id).toBe('u-1')
    expect(sentAs('GET')).toHaveLength(2)
  })
})

describe('telling of a write sent once whose answer never came', () => {
  it('names its method and route to the log and the tracker, never the host, the query or an id in the path', async () => {
    network({ lost: 2 })
    const db = createSupabaseAdminClient()
    await settle(db.from('workflow_runs').update({ status: 'failed' }).eq('id', 'r-1').eq('org_id', ORG))
    await settle(db.storage.from('covers').upload(`${ORG}/p.jpg`, new Uint8Array([1]), { contentType: 'image/jpeg', upsert: true }))

    const lines = vi.mocked(console.warn).mock.calls.map(([line]) => String(line))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('PATCH /rest/v1/workflow_runs')
    expect(lines[1]).toContain('POST /storage/v1/object/covers')
    for (const line of lines) expect(line).not.toMatch(/project\.supabase\.co|\?|eq\.|0b0c0d0e|p\.jpg/)
    expect(reported.mock.calls).toEqual([
      ['supabase.unanswered', lines[0], 'warning', { method: 'PATCH' }],
      ['supabase.unanswered', lines[1], 'warning', { method: 'POST' }],
    ])
  })

  it('names an Auth route by its endpoint, since the segment after it may be an id', async () => {
    network({ down: true })
    await expect(supabaseFetch(`${SUPABASE}/auth/v1/factors/${ORG}/verify`, { method: 'POST' })).rejects.toThrow('fetch failed')
    const lines = vi.mocked(console.warn).mock.calls.map(([line]) => String(line))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('POST /auth/v1/factors was sent once')
    expect(lines[0]).not.toContain(ORG)
  })

  it('stays quiet about a read and a marked write, which are asked again', async () => {
    network({ down: true })
    const db = createSupabaseAdminClient()
    await settle(db.from('workflow_runs').select('id').eq('org_id', ORG))
    await settle(db.rpc('ops_dispatch_once', { p_server: 's-1', p_generation: 1, p_kind: 'create', p_attempt: 1 }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value))
    expect(console.warn).not.toHaveBeenCalled()
    expect(reported).not.toHaveBeenCalled()
  })
})

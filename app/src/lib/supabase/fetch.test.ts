import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { onDatabaseWrite, type Written } from '@/lib/status-cache/writes'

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

type Sent = { readonly method: string; readonly path: string; readonly headers: Headers; readonly signal: AbortSignal | null }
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

type Network = {
  /** the answers to this many requests are lost after they arrived */
  readonly lost?: number
  readonly down?: boolean
  /** nothing is answered, and a request ends only when it is cancelled */
  readonly silent?: boolean
  /** what Supabase answers this many requests with (every one unless `refusals` says) before it answers as it should */
  readonly refuses?: () => Response
  readonly refusals?: number
}

/** A network that loses answers, is down, never answers, or brings back a refusal. */
function network({ lost = 0, down = false, silent = false, refuses, refusals = Infinity }: Network): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    const signal = init?.signal ?? null
    sent.push({ method, path: url.pathname, headers: new Headers(init?.headers), signal })
    if (silent) return new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))
    if (down || sent.length <= lost) throw new TypeError('fetch failed')
    if (refuses && sent.length <= refusals) return refuses()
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

/**
 * The global fetch as Next hands it to a page (`next/dist/server/lib/dedupe-fetch`): a read identical to one the page
 * has asked already is not sent, and gets that one's answer or its failure; a request with a signal is always sent.
 */
function insidePage(): void {
  const send = fetch
  const asked = new Map<string, Promise<Response>>()
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const { url, method, headers } = new Request(input, init)
    if (method !== 'GET' || init?.signal) return send(input, init)
    const key = JSON.stringify([url, [...headers.entries()]])
    const answer = asked.get(key) ?? send(input, init)
    asked.set(key, answer)
    return answer.then((response) => response.clone())
  })
}

/** How long a request kept its caller on the faked clock, and what it came to. */
async function timed<T>(request: () => PromiseLike<T>): Promise<{ readonly waitedMs: number; readonly result: T }> {
  vi.useFakeTimers()
  try {
    const started = Date.now()
    const done = Promise.resolve(request()).then((result) => ({ waitedMs: Date.now() - started, result }))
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
})
afterEach(() => {
  vi.unstubAllGlobals()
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

describe('a request nothing answers', () => {
  const read = (db: SupabaseClient) => db.from('workflow_runs').select('id').eq('org_id', ORG)

  it('is a failure after 10 seconds when it is a read of the database, and is not asked again', async () => {
    network({ silent: true })
    const { waitedMs, result } = await timed(() => read(createSupabaseAdminClient()))
    expect([waitedMs, sent.length]).toEqual([10_000, 1])
    expect(result.error?.message).toContain('no answer in 10 s')
    expect(told()).toEqual([
      { where: 'supabase.unanswered', line: '[supabase] GET /rest/v1/workflow_runs went unanswered at every try (no answer in 10 s)', level: 'warning', tags: { method: 'GET' } },
    ])
  })

  it('is a failure after 10 seconds when it is a read of Auth’s, and is not asked again', async () => {
    network({ silent: true })
    const { waitedMs, result } = await timed(() => createSupabaseAdminClient().auth.getUser('header.payload.signature'))
    expect([waitedMs, sent.length]).toEqual([10_000, 1])
    expect(result.data.user).toBeNull()
    expect(told().map(({ line }) => line)).toEqual(['[supabase] GET /auth/v1/user went unanswered at every try (no answer in 10 s)'])
  })

  it('is given 20 seconds when it writes, longer than the database and what stands before it take, then is cancelled', async () => {
    network({ silent: true })
    const { waitedMs, result } = await timed(() => createSupabaseAdminClient().from('workflow_runs').insert({ id: 'r-1' }))
    expect([waitedMs, sent.length]).toEqual([20_000, 1])
    expect(result.error).not.toBeNull()
    expect(sent[0]?.signal?.aborted).toBe(true)
    expect(told().map(({ line }) => line)).toEqual([
      '[supabase] POST /rest/v1/workflow_runs was sent once and no answer came (no answer in 20 s): it may have been carried out',
    ])
  })

  it('is given 20 seconds in all when it is a marked write, and is not sent again after them', async () => {
    network({ silent: true })
    const receipt = () => createSupabaseAdminClient().rpc('ops_dispatch_once', { p_server: 's-1', p_generation: 1, p_kind: 'create', p_attempt: 1 }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value)
    const { waitedMs } = await timed(receipt)
    expect([waitedMs, sent.length]).toEqual([20_000, 1])
  })

  it('keeps no clock running once it is answered', async () => {
    network({})
    vi.useFakeTimers()
    await read(createSupabaseAdminClient())
    await createSupabaseAdminClient().from('workflow_runs').insert({ id: 'r-1' })
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })

  it('still ends when its caller leaves first', async () => {
    network({ silent: true })
    const leaving = new AbortController()
    const sending = supabaseFetch(`${SUPABASE}/rest/v1/workflow_runs`, { method: 'POST', signal: leaving.signal })
    leaving.abort(new DOMException('The caller left', 'AbortError'))
    await expect(sending).rejects.toThrow('The caller left')
  })
})

describe('a design preview', () => {
  /** The Deploy checks the bundle it ships, which holds production's address, so each of these reached people's own sign-in. */
  const asks: readonly { readonly what: string; readonly ask: () => PromiseLike<{ readonly error: unknown }> }[] = [
    { what: 'a sign-in', ask: async () => (await createSupabaseServerClient()).auth.signInWithPassword({ email: 'someone@example.com', password: 'a long passphrase' }) },
    { what: 'a sign-up', ask: async () => (await createSupabaseServerClient()).auth.signUp({ email: 'someone@example.com', password: 'a long passphrase' }) },
    { what: 'a new password asked for', ask: async () => (await createSupabaseServerClient()).auth.resetPasswordForEmail('someone@example.com') },
    { what: 'a read', ask: () => createSupabaseAdminClient().from('organizations').select('id') },
    { what: 'a write', ask: () => createSupabaseAdminClient().from('organizations').delete().eq('id', ORG) },
  ]

  beforeEach(() => vi.stubEnv('UWU_DESIGN_PREVIEW', '1'))
  afterEach(() => vi.stubEnv('UWU_DESIGN_PREVIEW', undefined))

  it.each(asks)('refuses $what at once, and nothing of it leaves', async ({ ask }) => {
    network({})
    const { error } = await settle(ask())
    expect(error).toBeTruthy()
    expect(sent).toEqual([])
    expect(reported).not.toHaveBeenCalled()
  })
})

describe('reads inside a page, where Next sends one of each', () => {
  it('leave once however many parts of the page ask who is signed in', async () => {
    network({})
    insidePage()
    const db = createSupabaseAdminClient()
    await Promise.all([db.auth.getUser('header.payload.signature'), db.auth.getUser('header.payload.signature')])
    await db.auth.getUser('header.payload.signature')
    expect(sent).toHaveLength(1)
  })

  it('are really asked again after the network lost one, not handed the same failure (BUG-73)', async () => {
    network({ lost: 1 })
    insidePage()
    const { data, error } = await settle(createSupabaseAdminClient().auth.getUser('header.payload.signature'))
    expect(error).toBeNull()
    expect(data.user?.id).toBe('u-1')
    expect(sent).toHaveLength(2)
  })
})

/** What the reporter was told: it writes the log's line and tells the tracker in the same words. */
const told = () => reported.mock.calls.map(([where, line, level, tags]) => ({ where, line: String(line), level, tags }))

describe('telling of a request whose answer never came', () => {
  it('names a write\'s method and route, never the host, the query or an id in the path', async () => {
    network({ lost: 2 })
    const db = createSupabaseAdminClient()
    await settle(db.from('workflow_runs').update({ status: 'failed' }).eq('id', 'r-1').eq('org_id', ORG))
    await settle(db.storage.from('covers').upload(`${ORG}/p.jpg`, new Uint8Array([1]), { contentType: 'image/jpeg', upsert: true }))

    expect(told()).toEqual([
      {
        where: 'supabase.unanswered',
        line: '[supabase] PATCH /rest/v1/workflow_runs was sent once and no answer came (fetch failed): it may have been carried out',
        level: 'warning',
        tags: { method: 'PATCH' },
      },
      {
        where: 'supabase.unanswered',
        line: '[supabase] POST /storage/v1/object/covers was sent once and no answer came (fetch failed): it may have been carried out',
        level: 'warning',
        tags: { method: 'POST' },
      },
    ])
  })

  it('names an Auth route by its endpoint, since the segment after it may be an id', async () => {
    network({ down: true })
    await expect(supabaseFetch(`${SUPABASE}/auth/v1/factors/${ORG}/verify`, { method: 'POST' })).rejects.toThrow('fetch failed')
    expect(told()).toHaveLength(1)
    expect(told()[0]?.line).toContain('POST /auth/v1/factors was sent once')
    expect(told()[0]?.line).not.toContain(ORG)
  })

  it('tells of a database read, an Auth read and a marked write once, when the last of their tries went unanswered', async () => {
    network({ down: true })
    const db = createSupabaseAdminClient()
    await settle(db.from('workflow_runs').select('id').eq('org_id', ORG))
    await settle(db.auth.getUser('header.payload.signature'))
    await settle(db.rpc('ops_dispatch_once', { p_server: 's-1', p_generation: 1, p_kind: 'create', p_attempt: 1 }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value))
    expect(told()).toEqual([
      { where: 'supabase.unanswered', line: '[supabase] GET /rest/v1/workflow_runs went unanswered at every try (fetch failed)', level: 'warning', tags: { method: 'GET' } },
      { where: 'supabase.unanswered', line: '[supabase] GET /auth/v1/user went unanswered at every try (fetch failed)', level: 'warning', tags: { method: 'GET' } },
      { where: 'supabase.unanswered', line: '[supabase] POST /rest/v1/rpc/ops_dispatch_once went unanswered at every try (fetch failed)', level: 'warning', tags: { method: 'POST' } },
    ])
  })

  it('stays quiet about a read and a marked write that a later try brought back', async () => {
    network({ lost: 1 })
    const db = createSupabaseAdminClient()
    await settle(db.from('workflow_runs').select('id').eq('org_id', ORG))
    sent = []
    network({ lost: 1 })
    await settle(db.rpc('ops_dispatch_once', { p_server: 's-1', p_generation: 1, p_kind: 'create', p_attempt: 1 }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value))
    expect(reported).not.toHaveBeenCalled()
  })
})

/** A refusal as PostgREST words it: its code, its message, and the details that hold a row's own values. */
const refusal = (status: number, code: string, message: string) => () => json({ code, message, details: 'Key (org_id)=(0b0c0d0e) is not present', hint: null }, status)

describe('telling of a request Supabase refused', () => {
  it('names what was asked and why, never a value of the row, and the caller still reads the refusal', async () => {
    network({ refuses: refusal(409, '23503', 'insert or update on table "workflow_runs" violates foreign key constraint "workflow_runs_org_id_fkey"') })
    const { error } = await settle(createSupabaseAdminClient().from('workflow_runs').insert({ id: 'r-1' }))
    expect(error?.code).toBe('23503')
    expect(told()).toEqual([
      {
        where: 'supabase.refused',
        line: '[supabase] POST /rest/v1/workflow_runs was refused (409, 23503): insert or update on table "workflow_runs" violates foreign key constraint "workflow_runs_org_id_fkey"',
        level: 'error',
        tags: { code: '23503', method: 'POST', route: '/rest/v1/workflow_runs' },
      },
    ])
  })

  it('stays quiet about the refusals the application answers by name', async () => {
    for (const code of ['23505', '22023', '55006', '23001', 'P0001']) {
      sent = []
      network({ refuses: refusal(400, code, 'answered') })
      const { error } = await settle(createSupabaseAdminClient().from('workflow_runs').insert({ id: 'r-1' }))
      expect(error?.code).toBe(code)
    }
    expect(reported).not.toHaveBeenCalled()
  })

  it('leaves out words that may quote what a person typed', async () => {
    network({ refuses: refusal(400, '22P02', 'invalid input syntax for type uuid: "my mother\'s maiden name"') })
    await settle(createSupabaseAdminClient().from('workflow_runs').select('id').eq('id', 'x'))
    expect(told()).toEqual([
      {
        where: 'supabase.refused',
        line: '[supabase] GET /rest/v1/workflow_runs was refused (400, 22P02)',
        level: 'error',
        tags: { code: '22P02', method: 'GET', route: '/rest/v1/workflow_runs' },
      },
    ])
  })

  it('warns, rather than cries out, of a table a migration has yet to bring and of a session that ran out', async () => {
    for (const [status, code] of [[404, 'PGRST205'], [404, 'PGRST202'], [400, '42703'], [401, 'PGRST303']] as const) {
      sent = []
      network({ refuses: refusal(status, code, 'not here') })
      await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    }
    expect(told().map(({ level, tags }) => [level, tags.code])).toEqual([
      ['warning', 'PGRST205'],
      ['warning', 'PGRST202'],
      ['warning', '42703'],
      ['warning', 'PGRST303'],
    ])
  })

  it('tells of a database that is out as one cause, whatever was asked, and of a query that ran out of time by its route', async () => {
    network({ refuses: () => new Response('<html>Connection timed out</html>', { status: 522, headers: { 'content-type': 'text/html' } }) })
    await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    sent = []
    network({ refuses: refusal(500, '57014', 'canceling statement due to statement timeout') })
    await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    expect(told().map(({ tags }) => tags)).toEqual([{ code: 'http-522' }, { code: '57014', method: 'GET', route: '/rest/v1/workflow_runs' }])
    expect(told()[0]?.line).toBe('[supabase] GET /rest/v1/workflow_runs was refused (522, http-522)')
  })

  it('tells of a read the database was too busy for once, at the last try, and not at all when a try was answered', async () => {
    const busy = refusal(503, 'PGRST001', 'Database client error. Retrying the connection.')
    network({ refuses: busy })
    await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    expect(sentAs('GET')).toHaveLength(4)
    expect(told().map(({ tags }) => tags)).toEqual([{ code: 'PGRST001' }])

    reported.mockClear()
    sent = []
    network({ refuses: busy, refusals: 2 })
    const { error } = await settle(createSupabaseAdminClient().from('workflow_runs').select('id'))
    expect(error).toBeNull()
    expect(reported).not.toHaveBeenCalled()
  })

  it('tells of a count that failed, which comes back with no words', async () => {
    network({ refuses: () => new Response(null, { status: 500 }) })
    await settle(createSupabaseAdminClient().from('workflow_runs').select('id', { count: 'exact', head: true }))
    expect(told().map(({ line, tags }) => [line, tags])).toEqual([['[supabase] HEAD /rest/v1/workflow_runs was refused (500, http-500)', { code: 'http-500' }]])
  })

  it('takes Auth\'s and Storage\'s no for an answer, and tells of either only when it broke', async () => {
    const db = createSupabaseAdminClient()
    network({ refuses: () => json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400) })
    await settle(db.auth.signInWithPassword({ email: 'someone@example.com', password: 'wrong' }))
    network({ refuses: () => json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400) })
    await settle(db.storage.from('covers').download('o/p.jpg'))
    expect(reported).not.toHaveBeenCalled()

    network({ refuses: () => json({ code: 500, error_code: 'unexpected_failure', msg: 'Database error finding user' }, 500) })
    await settle(db.auth.getUser('header.payload.signature'))
    expect(told().map(({ line, tags }) => [line, tags])).toEqual([['[supabase] GET /auth/v1/user was refused (500, http-500)', { code: 'http-500' }]])
  })
})

describe('what a cache of the summary hears', () => {
  afterEach(() => onDatabaseWrite(null))

  it('a write of either client names its organization before and after, and a read says nothing', async () => {
    const heard: Written[] = []
    onDatabaseWrite((orgs) => heard.push(orgs))
    network({})
    await settle(createSupabaseAdminClient().from('workflow_runs').select('id').eq('org_id', ORG))
    expect(heard).toEqual([])
    await settle(createSupabaseAdminClient().from('workflow_runs').insert({ org_id: ORG }))
    const person = await createSupabaseServerClient()
    await settle(person.from('engine_connections').update({ label: 'x' }).eq('org_id', ORG))
    expect(heard).toEqual([[ORG], [ORG], [ORG], [ORG]])
  })

  it('a write the network lost is told too', async () => {
    const heard: Written[] = []
    onDatabaseWrite((orgs) => heard.push(orgs))
    network({ lost: 1 })
    await settle(createSupabaseAdminClient().rpc('provision_org', { p_name: 'Acme', p_slug: 'acme', p_owner: 'u-1' }))
    expect(heard).toEqual(['all', 'all'])
  })
})

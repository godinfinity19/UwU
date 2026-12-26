import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PROOF_BODY_BYTES, proofBody } from '@/lib/origin/proof-body'
import { fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The health answer's three database fields, read by the tool that switches the database: which phase the Worker is in,
 * whether that phase's home answers, and whether our own does, before anyone is sent to it. No detail of a failure is in
 * the answer, and a stranger asking often costs each database one read in 15 seconds.
 */

const stored = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase/admin', async () => {
  const { fakeClient } = await import('@/test/fake-supabase')
  return { createSupabaseAdminClient: () => fakeClient(stored.db as FakeDatabase, 'admin') }
})

const OWN = { url: 'https://data.example.com', anonKey: 'own-anon', serviceKey: 'own-service', doorKey: 'own-door' }
const SUPABASE = 'https://project.supabase.co'

type Seen = { url: URL; headers: Headers; redirect: RequestRedirect | undefined; signal: AbortSignal | null | undefined }
let asked: Seen[] = []
let answer: (url: URL) => Promise<Response> = async () => Response.json([])

let db: FakeDatabase
beforeEach(() => {
  db = fakeDatabase()
  stored.db = db
  asked = []
  answer = async () => Response.json([])
  vi.resetModules()
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'old-anon')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'old-service')
  vi.stubEnv('OWN_DATABASE', JSON.stringify(OWN))
  vi.stubEnv('DATABASE_PHASE', '')
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    asked.push({ url, headers: new Headers(init?.headers), redirect: init?.redirect, signal: init?.signal })
    return answer(url)
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const health = async (query = '') => {
  const { GET } = await import('./route')
  const answer = await GET(new Request(`https://dashboard.example.com/api/health${query}`))
  return (await answer.json()) as Record<string, unknown>
}

const askedOf = (origin: string): Seen[] => asked.filter(({ url }) => url.origin === origin)
const DATA = '/rest/v1/organizations'
const SIGN_IN = '/auth/v1/health'

describe('the health answer', () => {
  it('keeps its fields and says both databases answer', async () => {
    expect(await health()).toEqual({
      status: 'ok',
      service: 'uwumat9-app',
      commit: null,
      servedBy: 'worker',
      supabaseConfigured: true,
      databasePhase: 'supabase',
      databaseAnswers: true,
      ownDatabaseAnswers: true,
    })
    const ofThePhase = askedOf(SUPABASE)
    expect(ofThePhase.map(({ url }) => url.pathname).sort()).toEqual([SIGN_IN, DATA])
    const read = ofThePhase.find(({ url }) => url.pathname === DATA)!
    expect([read.headers.get('apikey'), read.headers.get('authorization'), read.url.searchParams.get('limit')]).toEqual(['old-service', 'Bearer old-service', '1'])
    for (const { headers } of ofThePhase) expect(headers.has('x-uwu-door')).toBe(false)
  })

  it('says our own server when it is the one that answers, and never what API_HOME says', async () => {
    vi.stubEnv('API_HOME', 'ovh')
    expect(await health()).toMatchObject({ servedBy: 'worker' })
    vi.stubEnv('API_HOME', '')
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
    expect(await health()).toMatchObject({ servedBy: 'ovh' })
  })

  it('asks our own before anyone is sent to it, and says of each what is true of it', async () => {
    answer = async (url) => (url.origin === OWN.url ? new Response(null, { status: 502 }) : Response.json([]))
    expect(await health()).toMatchObject({ databasePhase: 'supabase', databaseAnswers: true, ownDatabaseAnswers: false })
    const ours = askedOf(OWN.url)
    expect(ours.map(({ url }) => url.pathname).sort()).toEqual([SIGN_IN, DATA])
    for (const { headers } of ours) expect(headers.get('x-uwu-door')).toBe(OWN.doorKey)
    vi.advanceTimersByTime(16_000)
    answer = async (url) => (url.origin === OWN.url ? Response.json([]) : new Response(null, { status: 502 }))
    expect(await health()).toMatchObject({ databaseAnswers: false, ownDatabaseAnswers: true })
  })

  it('says our own does not answer while none is set', async () => {
    vi.stubEnv('OWN_DATABASE', '')
    expect(await health()).toMatchObject({ databaseAnswers: true, ownDatabaseAnswers: false })
    expect(askedOf(SUPABASE)).toHaveLength(asked.length)
  })

  it.each(['moving', 'settling', 'own'])('asks our own database in the phase %s, with the door key and following nothing', async (phase) => {
    vi.stubEnv('DATABASE_PHASE', phase)
    expect(await health()).toMatchObject({ databasePhase: phase, databaseAnswers: true, ownDatabaseAnswers: true })
    expect(asked).toHaveLength(2)
    for (const { url, headers, redirect, signal } of asked) {
      expect([url.origin, headers.get('x-uwu-door'), redirect]).toEqual([OWN.url, OWN.doorKey, 'manual'])
      expect(signal).toBeInstanceOf(AbortSignal)
    }
  })

  it.each([
    ['the data read is refused', '/rest/v1/organizations', 401],
    ['the sign-in service is down', '/auth/v1/health', 502],
  ])('says no when %s, and nothing of why', async (_what, path, status) => {
    answer = async (url) => (url.pathname === path ? new Response('secret detail', { status }) : Response.json([]))
    const said = await health()
    expect(said.databaseAnswers).toBe(false)
    expect(JSON.stringify(said)).not.toMatch(/secret detail|401|502/)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(String(status)))
  })

  it('says no when nothing answers in time', async () => {
    answer = async () => Promise.reject(new DOMException('timed out', 'TimeoutError'))
    expect((await health()).databaseAnswers).toBe(false)
  })

  it('says no, and asks nobody, with no home configured, no service key, or a design preview', async () => {
    vi.stubEnv('DATABASE_PHASE', 'own')
    vi.stubEnv('OWN_DATABASE', '')
    expect(await health()).toMatchObject({ supabaseConfigured: false, databaseAnswers: false })
    vi.stubEnv('DATABASE_PHASE', '')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    expect((await health()).databaseAnswers).toBe(false)
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'old-service')
    vi.stubEnv('UWU_DESIGN_PREVIEW', '1')
    expect((await health()).databaseAnswers).toBe(false)
    expect(asked).toHaveLength(0)
  })

  it('asks each once in 15 seconds, and again after, and keeps what each said apart', async () => {
    await health()
    await health()
    expect([askedOf(SUPABASE).length, askedOf(OWN.url).length]).toEqual([2, 2])
    vi.advanceTimersByTime(16_000)
    answer = async (url) => (url.origin === OWN.url ? new Response(null, { status: 502 }) : Response.json([]))
    await health()
    expect([askedOf(SUPABASE).length, askedOf(OWN.url).length]).toEqual([4, 4])
    vi.stubEnv('DATABASE_PHASE', 'own')
    expect((await health()).databaseAnswers).toBe(false)
    expect(asked).toHaveLength(8)
  })

  it('does not send a second probe while one is out: it gives the last answer', async () => {
    vi.stubEnv('DATABASE_PHASE', 'own')
    await health()
    vi.advanceTimersByTime(16_000)
    let release = (): void => undefined
    const held = new Promise<void>((done) => (release = done))
    answer = async () => held.then(() => new Response(null, { status: 500 }))
    const first = health()
    await vi.advanceTimersByTimeAsync(0)
    expect((await health()).databaseAnswers).toBe(true)
    release()
    expect((await first).databaseAnswers).toBe(false)
    expect(asked).toHaveLength(4)
  })
})

describe('whether our server is answered by the Worker’s door', () => {
  const SITE = 'https://site.example'
  const onOurServer = (): void => {
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
    vi.stubEnv('APP_URL', SITE)
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'))
  }
  const theDoor = (given: () => Promise<Response>): void => {
    answer = async (url) => (url.origin === SITE ? given() : Response.json([]))
  }
  const itsOwn = async (): Promise<Response> =>
    Response.json({ success: true }, { headers: { 'x-uwu-edge-status': '200' } })

  it('is asked only on our server, with a question that changes nothing', async () => {
    theDoor(itsOwn)
    expect(await health()).not.toHaveProperty('edgeAnswers')
    expect(askedOf(SITE)).toHaveLength(0)
    vi.resetModules()
    onOurServer()
    expect(await health()).toMatchObject({ servedBy: 'ovh', edgeAnswers: true })
    const [knock] = askedOf(SITE)
    expect(knock?.url.pathname).toBe('/api/edge')
    expect(knock?.headers.get('x-uwu-edge')).toMatch(/^v1\./)
  })

  it('counts a no from the limiter too: the door answered', async () => {
    onOurServer()
    theDoor(async () =>
      Response.json({ success: false }, { headers: { 'x-uwu-edge-status': '200' } }),
    )
    expect(await health()).toMatchObject({ edgeAnswers: true })
  })

  it.each([
    ['a challenge', async () => new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } })],
    ['a page that is not the door’s', async () => Response.json({ success: true })],
    ['a shut door', async () => new Response(null, { status: 404 })],
    ['another operation’s answer', async () => Response.json({ heard: 1 }, { headers: { 'x-uwu-edge-status': '200' } })],
    ['nothing at all', async () => Promise.reject(new TypeError('secret address'))],
  ])('is false for %s, and the health still answers', async (_what, given) => {
    onOurServer()
    theDoor(given)
    const said = await health()
    expect(said).toMatchObject({ status: 'ok', edgeAnswers: false, databaseAnswers: true })
    expect(JSON.stringify(said)).not.toContain('secret')
  })

  it('is false without the site’s address or the key, and the health still answers', async () => {
    onOurServer()
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '')
    expect(await health()).toMatchObject({ status: 'ok', edgeAnswers: false })
  })

  it('gives up on a silent door well before the switch script does, and asks once in 15 seconds', async () => {
    onOurServer()
    theDoor(() => new Promise<Response>(() => undefined))
    const first = health()
    // the note is signed off the clock, so the wait starts only once the question is out
    await vi.waitFor(() => expect(askedOf(SITE)).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await first).toMatchObject({ edgeAnswers: false })
    await health()
    expect(askedOf(SITE)).toHaveLength(1)
    vi.advanceTimersByTime(16_000)
    theDoor(itsOwn)
    expect(await health()).toMatchObject({ edgeAnswers: true })
  })

  it('gives the last answer to who asks while the next question is out', async () => {
    onOurServer()
    theDoor(itsOwn)
    await health()
    vi.advanceTimersByTime(16_000)
    theDoor(() => new Promise<Response>(() => undefined))
    const first = health()
    await vi.waitFor(() => expect(askedOf(SITE)).toHaveLength(2))
    expect(await health()).toMatchObject({ edgeAnswers: true })
    expect(askedOf(SITE)).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await first).toMatchObject({ edgeAnswers: false })
  })

  it('tells two who ask at once the same, as the switch script does for the two hosts', async () => {
    onOurServer()
    theDoor(itsOwn)
    const both = await Promise.all([health(), health()])
    expect(both.map((said) => said.edgeAnswers)).toEqual([true, true])
  })
})

describe('whether our server’s key opens what the site sealed', () => {
  const PROBE = '?home=ovh'
  const onOurServer = (key = 7): void => {
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, key).toString('base64'))
  }
  const at = (day: number): string => `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`
  async function seal(keys: number[], refresh: number | null = 7): Promise<void> {
    const { encryptSecret } = await import('@/lib/crypto/encryption')
    // the key is stubbed and used with nothing awaited between, so each value gets its own
    const sealedWith = (key: number, value: string): string => {
      vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, key).toString('base64'))
      return encryptSecret(value)
    }
    db.tables.engine_connections = keys.map((key, i) => ({
      api_key_ciphertext: sealedWith(key, 'engine-secret'),
      created_at: at(i + 1),
    }))
    db.tables.publishing_accounts = [
      {
        token_ciphertext: sealedWith(7, 'token-secret'),
        refresh_ciphertext: refresh === null ? null : sealedWith(refresh, 'refresh-secret'),
        connected_at: at(1),
      },
    ]
  }

  it('is true when every value opens, or nothing is sealed yet', async () => {
    await seal([7, 7], null)
    onOurServer()
    expect(await health(PROBE)).toMatchObject({ sealedOpens: true })
    vi.resetModules()
    db.tables = {}
    expect(await health(PROBE)).toMatchObject({ sealedOpens: true })
  })

  it.each([
    ['the oldest connection', [9, 7, 7, 7, 7, 7, 7], 7, 'engine_connections.api_key_ciphertext'],
    ['the newest connection', [7, 7, 7, 7, 7, 7, 9], 7, 'engine_connections.api_key_ciphertext'],
    ['a refresh token', [7], 9, 'publishing_accounts.refresh_ciphertext'],
  ])('is false when %s does not open, and only the column is named', async (_what, keys, refresh, column) => {
    await seal(keys, refresh)
    onOurServer()
    const said = await health(PROBE)
    expect(said).toMatchObject({ status: 'ok', sealedOpens: false })
    const logged = vi.mocked(console.warn).mock.calls.flat().join('\n')
    expect(logged).toContain(`a sealed value does not open: ${column}`)
    expect(logged + JSON.stringify(said)).not.toMatch(/secret|v2\.|key id|[0-9a-f]{8}/)
  })

  it('is false for another key on our server altogether', async () => {
    await seal([7])
    onOurServer(9)
    expect(await health(PROBE)).toMatchObject({ sealedOpens: false })
  })

  it('reads a few rows with the service role, newest and oldest, and no more in 15 seconds', async () => {
    await seal([7])
    onOurServer()
    await health(PROBE)
    await health(PROBE)
    expect(db.queries.map(({ client, table, op }) => `${client} ${op} ${table}`).sort()).toEqual([
      'admin select engine_connections',
      'admin select engine_connections',
      'admin select publishing_accounts',
      'admin select publishing_accounts',
    ])
  })

  it('is said, and read, only on our server and only to the signed question', async () => {
    await seal([7])
    expect(await health(PROBE)).not.toHaveProperty('sealedOpens')
    vi.resetModules()
    onOurServer()
    expect(await health()).not.toHaveProperty('sealedOpens')
    expect(await health('?home=worker')).not.toHaveProperty('sealedOpens')
    expect(db.queries).toHaveLength(0)
  })

  it('is false, and the health still answers, when a column cannot be read', async () => {
    db.failures.publishing_accounts = { code: '42501', message: 'denied for secret-table' }
    onOurServer()
    const said = await health(PROBE)
    expect(said).toMatchObject({ status: 'ok', sealedOpens: false })
    const logged = vi.mocked(console.warn).mock.calls.flat().join('\n')
    expect(logged).toContain('a sealed column could not be read: publishing_accounts.token_ciphertext')
    expect(logged).not.toContain('denied')
  })
})

describe('whether a body comes to our server whole', () => {
  const PROOF = '?home=ovh'
  const onOurServer = (): void => void vi.stubEnv('UWU_SERVED_BY', 'ovh')
  const send = async (body: BodyInit | null = proofBody(), query = PROOF): Promise<Response> => {
    const { POST } = await import('./route')
    const init: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half' }
    return POST(new Request(`https://dashboard.example.com/api/health${query}`, init))
  }

  it('is said of the very bytes that are sent for it, and of no others', async () => {
    onOurServer()
    expect(await (await send()).json()).toEqual({ bodyArrives: true })
    const whole = proofBody()
    const others = [whole.subarray(1), new Uint8Array([...whole, 97]), new Uint8Array(whole.length)]
    for (const other of [...others, null])
      expect(await (await send(other)).json()).toEqual({ bodyArrives: false })
  })

  it('is false, not an error, of a body that breaks off', async () => {
    onOurServer()
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(proofBody().subarray(0, 9))
        controller.error(new Error('the line was cut'))
      },
    })
    expect(await (await send(broken)).json()).toEqual({ bodyArrives: false })
  })

  it('lets go of a body once it is longer than the one it knows', async () => {
    onOurServer()
    const letGo = vi.fn()
    let given = 0
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => (given++, controller.enqueue(new Uint8Array(PROOF_BODY_BYTES / 2))),
      cancel: letGo,
    })
    expect(await (await send(endless)).json()).toEqual({ bodyArrives: false })
    expect(letGo).toHaveBeenCalledOnce()
    // the third passes the length, and a stream keeps one more ready
    expect(given).toBeLessThanOrEqual(4)
  })

  it('costs a stranger’s asking no query and no request', async () => {
    onOurServer()
    await send()
    expect(asked).toHaveLength(0)
    expect(db.queries).toHaveLength(0)
  })

  it('is asked of our server alone, by the signed question: any other body is refused as ever', async () => {
    const refused = async (query: string) => {
      const refusal = await send(proofBody(), query)
      return [refusal.status, await refusal.text()]
    }
    expect(await refused(PROOF)).toEqual([405, ''])
    onOurServer()
    for (const query of ['', '?home=worker']) expect(await refused(query)).toEqual([405, ''])
  })
})

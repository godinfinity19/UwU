import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The health answer's two database fields, read by the tool that switches the database: which phase the Worker is in,
 * and whether that phase's home answers. No detail of a failure is in the answer, and a stranger asking often costs
 * the database one read in 15 seconds.
 */

const OWN = { url: 'https://data.example.com', anonKey: 'own-anon', serviceKey: 'own-service', doorKey: 'own-door' }
const SUPABASE = 'https://project.supabase.co'

type Seen = { url: URL; headers: Headers; redirect: RequestRedirect | undefined; signal: AbortSignal | null | undefined }
let asked: Seen[] = []
let answer: (url: URL) => Promise<Response> = async () => Response.json([])

beforeEach(() => {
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

const health = async () => (await (await import('./route')).GET()).json() as Promise<Record<string, unknown>>

describe('the health answer', () => {
  it('keeps its fields and says the database of the phase answers', async () => {
    expect(await health()).toEqual({
      status: 'ok',
      service: 'uwumat9-app',
      commit: null,
      supabaseConfigured: true,
      databasePhase: 'supabase',
      databaseAnswers: true,
    })
    expect(asked.map(({ url }) => `${url.origin}${url.pathname}`).sort()).toEqual([`${SUPABASE}/auth/v1/health`, `${SUPABASE}/rest/v1/organizations`])
    const read = asked.find(({ url }) => url.pathname.startsWith('/rest'))!
    expect([read.headers.get('apikey'), read.headers.get('authorization'), read.url.searchParams.get('limit')]).toEqual(['old-service', 'Bearer old-service', '1'])
    for (const { headers } of asked) expect(headers.has('x-uwu-door')).toBe(false)
  })

  it.each(['moving', 'settling', 'own'])('asks our own database in the phase %s, with the door key and following nothing', async (phase) => {
    vi.stubEnv('DATABASE_PHASE', phase)
    expect(await health()).toMatchObject({ databasePhase: phase, databaseAnswers: true })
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

  it('asks once in 15 seconds, and again after, and keeps nothing across a change of home', async () => {
    await health()
    await health()
    expect(asked).toHaveLength(2)
    vi.advanceTimersByTime(16_000)
    await health()
    expect(asked).toHaveLength(4)
    vi.stubEnv('DATABASE_PHASE', 'own')
    await health()
    expect(asked).toHaveLength(6)
  })

  it('does not send a second probe while one is out: it gives the last answer', async () => {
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

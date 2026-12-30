import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SESSION_COOKIE_NAME } from './session-cookie'

/**
 * The three Supabase clients against our own database, at the network: every request they make, the libraries' own
 * included, goes to our address with the door key and follows no redirect; Supabase's address is never given the key;
 * and the session is kept in one cookie of the dashboard's host alone, which every client reads and writes alike.
 */

type Attributes = { domain?: string; maxAge?: number }
const jar = vi.hoisted(() => new Map<string, string>())
/** What each cookie was last set with, a cleared one too. */
const attributes = vi.hoisted(() => new Map<string, Attributes>())
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: Attributes) => {
      attributes.set(name, options)
      if (value) jar.set(name, value)
      else jar.delete(name)
    },
  }),
}))

const PRODUCTION = 'https://tzdrfyzlnicpwawgdtxv.supabase.co'
const OWN = { url: 'https://data.example.com', anonKey: 'own-anon', serviceKey: 'own-service', doorKey: 'own-door' }
const USER = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'a@example.com' }

type Sent = { url: URL; method: string; headers: Headers; redirect: RequestRedirect | undefined }
let sent: Sent[] = []

const session = (expiresAt: number) => ({
  access_token: [{ alg: 'HS256', typ: 'JWT' }, { sub: USER.id, exp: expiresAt }, 'signature'].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.'),
  refresh_token: 'refresh-1',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: expiresAt,
  user: USER,
})
const soon = () => Math.floor(Date.now() / 1000)

function answer(url: URL): Response {
  if (url.pathname === '/auth/v1/token') return Response.json(session(soon() + 3600))
  if (url.pathname.startsWith('/auth/v1/admin/users')) return Response.json({ users: [], ...USER })
  if (url.pathname.startsWith('/auth/v1/')) return Response.json(USER)
  if (url.pathname.startsWith('/storage/v1/object/list')) return Response.json([])
  if (url.pathname.startsWith('/storage/v1/')) return Response.json({ Key: 'k', Id: 'i', signedURL: '/x' })
  return Response.json([])
}

beforeEach(() => {
  sent = []
  jar.clear()
  attributes.clear()
  vi.resetModules()
  vi.stubEnv('DATABASE_PHASE', 'own')
  vi.stubEnv('OWN_DATABASE', JSON.stringify(OWN))
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', PRODUCTION)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'old-anon')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'old-service')
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    sent.push({ url, method: init?.method ?? 'GET', headers: new Headers(init?.headers), redirect: init?.redirect })
    return answer(url)
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const serverClient = async () => (await import('./server')).createSupabaseServerClient()
const adminClient = async () => (await import('./admin')).createSupabaseAdminClient()

/** Signs a person in the way the sign-in page does. */
async function signIn(): Promise<void> {
  const { error } = await (await serverClient()).auth.signInWithPassword({ email: USER.email, password: 'p' })
  if (error) throw error
}

/** The cookie's session, its access token run out, as it is an hour after signing in. */
function runOut(): void {
  const stale = { ...session(soon() - 60) }
  jar.set(SESSION_COOKIE_NAME, `base64-${Buffer.from(JSON.stringify(stale)).toString('base64url')}`)
}

/** Everything the product asks of Auth, the data API and storage, through the client it asks it with. */
async function askEverything(): Promise<void> {
  const server = await serverClient()
  await server.auth.signInWithPassword({ email: USER.email, password: 'p' })
  await server.auth.signUp({ email: USER.email, password: 'p' })
  await server.auth.signInWithOtp({ email: USER.email })
  await server.auth.resetPasswordForEmail(USER.email)
  await server.auth.signInWithIdToken({ provider: 'google', token: 't' })
  await server.auth.getUser()
  await server.auth.updateUser({ password: 'p2' })
  await server.from('organizations').select('id')
  await server.rpc('provision_org' as never)
  await server.auth.signOut()
  const admin = await adminClient()
  await admin.auth.admin.getUserById(USER.id)
  await admin.auth.admin.deleteUser(USER.id)
  await admin.auth.admin.listUsers()
  await admin.from('organizations').insert({} as never)
  const covers = admin.storage.from('covers')
  await covers.upload('a/b.jpg', new Uint8Array([1]), { upsert: true })
  await covers.download('a/b.jpg')
  await covers.list('a')
  await covers.remove(['a/b.jpg'])
  await covers.createSignedUrl('a/b.jpg', 60)
}

describe('every request to our own database', () => {
  it('goes to our address with the door key and follows no redirect', async () => {
    await askEverything()
    const paths = new Set(sent.map(({ url }) => url.pathname.split('/').slice(1, 4).join('/')))
    expect([...paths]).toEqual(expect.arrayContaining(['auth/v1/token', 'auth/v1/signup', 'auth/v1/admin', 'rest/v1/organizations', 'rest/v1/rpc', 'storage/v1/object']))
    for (const { url, method, headers, redirect } of sent) {
      const asked = `${method} ${url.pathname}`
      expect(url.origin, asked).toBe(OWN.url)
      expect(headers.get('x-uwu-door'), asked).toBe(OWN.doorKey)
      expect(redirect, asked).toBe('manual')
    }
  })

  it('from the middleware too', async () => {
    await signIn()
    runOut()
    sent = []
    const { updateSession } = await import('./middleware')
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    await updateSession(new NextRequest('https://dashboard.example.com/overview', { headers: { cookie } }))
    expect(sent.length).toBeGreaterThan(0)
    for (const { url, headers, redirect } of sent) {
      expect([url.origin, headers.get('x-uwu-door'), redirect]).toEqual([OWN.url, OWN.doorKey, 'manual'])
    }
  })

  it('never gives Supabase’s address the key', async () => {
    vi.stubEnv('DATABASE_PHASE', 'supabase')
    await askEverything()
    for (const { url, headers } of sent) expect([url.origin, headers.has('x-uwu-door')]).toEqual([PRODUCTION, false])
  })
})

/** The attributes a browser asks of a cookie before it keeps it under a `__Host-` name, and keeps it from scripts. */
const DASHBOARD_ONLY = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' }

describe('the session’s cookie', () => {
  it('belongs to the host that set it and to no script, from both of its writers', async () => {
    vi.stubEnv('COOKIE_DOMAIN', '.example.com')
    await signIn()
    const written = [...attributes].map(([name, options]) => ({ name, ...options }))
    runOut()
    const { updateSession } = await import('./middleware')
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    const renewed = (await updateSession(new NextRequest('https://dashboard.example.com/overview', { headers: { cookie } }))).cookies.getAll()
    expect(written.length).toBeGreaterThan(0)
    expect(renewed.length).toBeGreaterThan(0)
    for (const one of [...written, ...renewed]) {
      expect(one.name).toMatch(/^__Host-/)
      expect(one, one.name).toMatchObject(DASHBOARD_ONLY)
      expect(one.domain, one.name).toBeUndefined()
    }
  })

  it('is cleared in a way the browser takes: a clear without Secure leaves a `__Host-` cookie where it is', async () => {
    await signIn()
    await (await serverClient()).auth.signOut()
    expect(attributes.get(SESSION_COOKIE_NAME)).toMatchObject({ ...DASHBOARD_ONLY, maxAge: 0 })
  })

  it('is the only one a session is read from: one under the name before it opens nothing', async () => {
    const value = `base64-${Buffer.from(JSON.stringify(session(soon() + 3600))).toString('base64url')}`
    jar.set('sb-tzdrfyzlnicpwawgdtxv-auth-token', value)
    const { data: before } = await (await serverClient()).auth.getSession()
    expect(before.session).toBeNull()
    jar.set(SESSION_COOKIE_NAME, value)
    const { data: now } = await (await serverClient()).auth.getSession()
    expect(now.session?.refresh_token).toBe('refresh-1')
  })

  it('is renewed into the same cookie, chunks and all, and nothing else changes its name', async () => {
    await signIn()
    runOut()
    sent = []
    const server = await serverClient()
    await server.auth.getUser()
    expect(sent.map(({ url }) => url.pathname)).toContain('/auth/v1/token')
    expect([...jar.keys()]).toContain(SESSION_COOKIE_NAME)
    expect([...jar.keys()].every((name) => name === SESSION_COOKIE_NAME || name.startsWith(`${SESSION_COOKIE_NAME}.`))).toBe(true)
  })

  it('keeps the PKCE verifier beside it, where the callback finds it', async () => {
    const before = await serverClient()
    await before.auth.signInWithOtp({ email: USER.email, options: { emailRedirectTo: 'https://dashboard.example.com/auth/callback' } })
    const verifiers = [...jar.keys()].filter((name) => name.includes('code-verifier'))
    expect(verifiers.length).toBeGreaterThan(0)
    for (const name of verifiers) expect(name.startsWith(`${SESSION_COOKIE_NAME}-`)).toBe(true)
    sent = []
    const after = await serverClient()
    const { error } = await after.auth.exchangeCodeForSession('the-code')
    expect(error).toBeNull()
    expect(sent[0]?.url.origin).toBe(OWN.url)
  })
})

describe('the admin client', () => {
  it('is made again when the address or the key changes, and kept while they do not', async () => {
    const first = await adminClient()
    expect(await adminClient()).toBe(first)
    vi.stubEnv('DATABASE_PHASE', 'supabase')
    const second = await adminClient()
    expect(second).not.toBe(first)
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'another')
    expect(await adminClient()).not.toBe(second)
  })

  it.each(['url', 'doorKey'] as const)('is made again when the %s alone changes', async (part) => {
    const first = await adminClient()
    const changed = { ...OWN, [part]: part === 'url' ? 'https://data2.example.com' : 'another-door' }
    vi.stubEnv('OWN_DATABASE', JSON.stringify(changed))
    expect(await adminClient()).not.toBe(first)
  })
})

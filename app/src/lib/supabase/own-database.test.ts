import { createServerClient } from '@supabase/ssr'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SESSION_COOKIE_NAME } from './session-cookie'

/**
 * The three Supabase clients against our own database, at the network: every request they make, the libraries' own
 * included, goes to our address with the door key and follows no redirect; Supabase's address is never given the key;
 * and the session a person signed in with before the move is the one the clients read after it.
 */

const jar = vi.hoisted(() => new Map<string, string>())
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name)),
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

/** A session cookie exactly as the code before the move wrote it: `@supabase/ssr` with no name of its own. */
async function signInAsBefore(expiresAt: number): Promise<void> {
  const before = createServerClient(PRODUCTION, 'old-anon', {
    cookies: {
      getAll: () => [],
      setAll: (all) => all.forEach(({ name, value }) => jar.set(name, value)),
    },
  })
  const { error } = await before.auth.setSession(session(expiresAt))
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
    await signInAsBefore(soon() + 3600)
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

describe('a session across the move', () => {
  it('is named today as this build names it', async () => {
    await signInAsBefore(soon() + 3600)
    expect([...jar.keys()]).toEqual([SESSION_COOKIE_NAME])
  })

  it('written before the move is read by both clients after it, so nobody is signed out', async () => {
    await signInAsBefore(soon() + 3600)
    const server = await serverClient()
    const { data } = await server.auth.getSession()
    expect(data.session?.refresh_token).toBe('refresh-1')
  })

  it('is renewed into the same cookie, chunks and all, and nothing else changes its name', async () => {
    await signInAsBefore(soon() + 3600)
    runOut()
    sent = []
    const server = await serverClient()
    await server.auth.getUser()
    expect(sent.map(({ url }) => url.pathname)).toContain('/auth/v1/token')
    expect([...jar.keys()]).toContain(SESSION_COOKIE_NAME)
    expect([...jar.keys()].every((name) => name === SESSION_COOKIE_NAME || name.startsWith(`${SESSION_COOKIE_NAME}.`))).toBe(true)
  })

  it('keeps the PKCE verifier beside it, where the callback after the move finds it', async () => {
    vi.stubEnv('DATABASE_PHASE', 'supabase')
    const before = await serverClient()
    await before.auth.signInWithOtp({ email: USER.email, options: { emailRedirectTo: 'https://dashboard.example.com/auth/callback' } })
    const verifiers = [...jar.keys()].filter((name) => name.includes('code-verifier'))
    expect(verifiers.length).toBeGreaterThan(0)
    for (const name of verifiers) expect(name.startsWith(`${SESSION_COOKIE_NAME}-`)).toBe(true)
    vi.stubEnv('DATABASE_PHASE', 'own')
    sent = []
    const after = await serverClient()
    const { error } = await after.auth.exchangeCodeForSession('the-code')
    expect(error).toBeNull()
    expect(sent[0]?.url.origin).toBe(OWN.url)
  })

  it('keeps the name off the organisation cookie’s attributes', async () => {
    const { zoneCookieOptions } = await import('@/lib/env')
    expect(zoneCookieOptions()).not.toHaveProperty('name')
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

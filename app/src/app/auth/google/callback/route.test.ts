import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { authCalls, fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * Where Google sends a person back from signing in (ISSUES INF-30). What it promises: the cookie is spent on
 * arrival, a code is taken only with the state sealed for it, the code is exchanged with its verifier for Google's
 * ID token, Supabase is handed that token with the nonce, and the person lands on the page the sign-in started
 * from. Anything else lands on the sign-in page with a reason, and nothing about the token reaches a page.
 */

const DASHBOARD = 'https://dashboard.uwumat9.com'
const CALLBACK = `${DASHBOARD}/auth/google/callback`
const GOOGLE_CLIENT = 'client-123.apps.googleusercontent.com'

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  jar: new Map<string, string>(),
  deleted: [] as { name: string; path?: string }[],
  tokenRequests: [] as URLSearchParams[],
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
  tokenAnswer: { status: 200, body: { access_token: 'ya29.x', expires_in: 3599, id_token: 'id.token.signature' } as Record<string, unknown> },
}))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { name, value: state.jar.get(name) } : undefined),
    delete: (cookie: { name: string; path?: string }) => {
      state.deleted.push(cookie)
      state.jar.delete(cookie.name)
    },
  }),
}))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))

const { GET } = await import('./route')
const { openGoogleSignIn, readGoogleReturn } = await import('@/lib/auth/google-sign-in')

/** A sign-in opened the way the sign-in page opens it: its sealed cookie set, its state returned. */
async function opened(next = '/invite/9f2c'): Promise<{ state: string; nonce: string }> {
  const started = await openGoogleSignIn({ clientId: GOOGLE_CLIENT, redirectUri: CALLBACK, next })
  state.jar.set('uwu_google_signin', started.sealed)
  const sealedState = new URL(started.url).searchParams.get('state') ?? ''
  const back = readGoogleReturn(new URL(`${CALLBACK}?code=probe&state=${sealedState}`), started.sealed)
  if (back === null || 'denied' in back) throw new Error('the sealed cookie did not open')
  return { state: sealedState, nonce: back.nonce }
}

const arrive = (query: string): Promise<Response> => GET(new Request(`${CALLBACK}?${query}`))

beforeEach(() => {
  state.db = fakeDatabase()
  state.jar.clear()
  state.deleted = []
  state.tokenRequests = []
  state.tokenAnswer = { status: 200, body: { access_token: 'ya29.x', expires_in: 3599, id_token: 'id.token.signature' } }
  vi.stubEnv('DASHBOARD_URL', DASHBOARD)
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_ID', GOOGLE_CLIENT)
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', 'secret-for-tests')
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(new Uint8Array(32).fill(7)).toString('base64'))
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    state.tokenRequests.push(new URLSearchParams(String(init.body)))
    return new Response(JSON.stringify(state.tokenAnswer.body), { status: state.tokenAnswer.status, headers: { 'content-type': 'application/json' } })
  })
  state.told = []
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the Google sign-in callback', () => {
  it('hands Supabase Google’s ID token with the nonce, and lands on the page the sign-in started from', async () => {
    const { state: sealedState, nonce } = await opened('/invite/9f2c')
    const response = await arrive(`code=the-code&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/invite/9f2c`)
    expect(state.tokenRequests[0]?.get('code')).toBe('the-code')
    expect(state.tokenRequests[0]?.get('redirect_uri')).toBe(CALLBACK)
    expect(state.tokenRequests[0]?.get('code_verifier')?.length).toBeGreaterThanOrEqual(43)
    expect(authCalls(state.db, 'signInWithIdToken')[0]?.args).toEqual({ provider: 'google', token: 'id.token.signature', nonce })
  })

  it('spends the cookie on arrival, whatever happens next', async () => {
    const { state: sealedState } = await opened()
    await arrive(`code=the-code&state=${sealedState}`)
    expect(state.deleted).toEqual([{ name: 'uwu_google_signin', path: '/auth/google' }])
  })

  it('takes no code with another state or without its cookie, and asks Google nothing', async () => {
    await opened()
    const forged = await arrive(`code=the-code&state=${'x'.repeat(43)}`)
    expect(forged.headers.get('location')).toBe(`${DASHBOARD}/login?error=auth_callback`)
    state.jar.clear()
    const bare = await arrive(`code=the-code&state=${'x'.repeat(43)}`)
    expect(bare.headers.get('location')).toBe(`${DASHBOARD}/login?error=auth_callback`)
    expect(state.tokenRequests).toHaveLength(0)
    expect(authCalls(state.db, 'signInWithIdToken')).toHaveLength(0)
  })

  it('reads a sign-in cancelled on Google’s screen as not finished, and keeps where it was going', async () => {
    const { state: sealedState } = await opened()
    const response = await arrive(`error=access_denied&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/login?error=auth_callback&next=%2Finvite%2F9f2c`)
    expect(state.tokenRequests).toHaveLength(0)
  })

  it('says Google sign-in did not go through when Google refuses the code', async () => {
    const { state: sealedState } = await opened()
    state.tokenAnswer = { status: 400, body: { error: 'invalid_grant', error_description: 'Bad Request' } }
    const response = await arrive(`code=the-code&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/login?error=google_oauth&next=%2Finvite%2F9f2c`)
    expect(authCalls(state.db, 'signInWithIdToken')).toHaveLength(0)
    expect(state.told).toEqual([['auth.sign-in', expect.stringContaining('expired: Bad Request'), 'error', { step: 'code' }]])
  })

  it('says Google sign-in did not go through when Supabase refuses the token, and tells why without the token', async () => {
    const { state: sealedState } = await opened()
    state.db.auth.signInWithIdToken = { data: { user: null, session: null }, error: { message: 'Unacceptable audience in id_token' } }
    const response = await arrive(`code=the-code&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/login?error=google_oauth&next=%2Finvite%2F9f2c`)
    expect(state.told).toEqual([['auth.sign-in', expect.stringContaining('Unacceptable audience'), 'error', { step: 'token' }]])
    expect(JSON.stringify(state.told)).not.toContain('id.token.signature')
  })

  it('says Google is off when the company’s Google client is not set up here, and tells which setting is missing', async () => {
    const { state: sealedState } = await opened()
    vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', '')
    const response = await arrive(`code=the-code&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/login?error=google_off&next=%2Finvite%2F9f2c`)
    expect(state.told).toEqual([['auth.setup', expect.stringContaining('YOUTUBE_OAUTH_CLIENT_SECRET'), 'error']])
  })

  it('never lands outside this site, whatever the sealed landing page says', async () => {
    const { state: sealedState } = await opened('//evil.example')
    const response = await arrive(`code=the-code&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/overview`)
  })
})

describe('a Google sign-in that did not go through', () => {
  it('keeps the page the sign-in started from, for the next try', async () => {
    const { state: sealedState } = await opened('/invite/9f2c')
    state.tokenAnswer = { status: 400, body: { error: 'invalid_grant', error_description: 'Bad Request' } }
    const response = await arrive(`code=the-code&state=${sealedState}`)
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/login?error=google_oauth&next=%2Finvite%2F9f2c`)
  })
})

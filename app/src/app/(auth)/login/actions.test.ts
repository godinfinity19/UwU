import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isolate } from '@/lib/text'
import { authCalls, fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The three doors anyone can knock on without an account — sign in, sign up,
 * forgotten password — and the Google start. What they promise: an e-mail and
 * an address get a fixed number of tries, a forged forwarding header buys no
 * more, a sign-in never lands outside this site whatever `next` says, the
 * callback carries the page the sign-in started from, and what Supabase refused
 * comes back as something the person can act on. Supabase Auth is a fake that
 * records every call; the rate limiter, the landing rules and the URL helpers
 * are the real ones.
 */

const DASHBOARD = 'https://dashboard.uwumat9.com'
const CALLBACK = `${DASHBOARD}/auth/callback`

const state = vi.hoisted(() => {
  class Redirected extends Error {
    constructor(readonly url: string) {
      super(`redirect → ${url}`)
    }
  }
  return {
    db: null as unknown as FakeDatabase,
    headers: new Headers(),
    Redirected,
    /** The Workers binding when "on the Worker"; undefined is every other runtime. */
    shared: undefined as undefined | { limit: (options: { key: string }) => Promise<{ success: boolean }> },
    /** What Supabase Auth's settings say about Google (`lib/auth/providers`). */
    google: 'on' as 'on' | 'off' | 'unknown',
    /** Cookies the actions set, by name. */
    cookiesSet: new Map<string, { value: string; options: Record<string, unknown> }>(),
    /** What the error tracker was told, each as where, line, level and tags. */
    told: [] as unknown[][],
  }
})

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))

vi.mock('next/headers', () => ({
  headers: async () => state.headers,
  cookies: async () => ({
    set: (name: string, value: string, options: Record<string, unknown>) => state.cookiesSet.set(name, { value, options }),
  }),
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new state.Redirected(url)
  },
}))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/guardrails/edge-limiter', () => ({ AUTH_LIMITER: 'AUTH_RATE_LIMITER', sharedLimiter: () => state.shared }))
vi.mock('@/lib/auth/providers', () => ({ googleSignInState: async () => state.google }))

const { forgotPasswordAction, googleOAuthAction, loginAction, signupAction } = await import('./actions')
const { _clearRateLimits } = await import('@/lib/guardrails/rate-limit')

/*
 * What a person types into a password field, kept in names that do not say
 * "password": a secrets scanner (GitGuardian's "Generic Password") reads a
 * password field set to a quoted literal as a hard-coded credential, and every
 * test value written that way opened an incident. These are test strings only.
 */
const TYPED = 'correct horse battery'
const MISTYPED = 'not what was set'
const TOO_SHORT = 'short'
const TOO_LONG = 'x'.repeat(73)

let people = 0
const someone = (): string => `person-${++people}@shop.example.com`

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const redirectedTo = (url: string) => ({ url })

/** The same caller at another address. */
function comeFrom(address: string): void {
  state.headers = new Headers({ host: 'dashboard.uwumat9.com', 'cf-connecting-ip': address })
}

beforeEach(() => {
  _clearRateLimits() // every test knocks from one network
  state.told.length = 0
  state.google = 'on'
  state.cookiesSet.clear()
  state.db = fakeDatabase()
  state.db.user = null
  state.headers = new Headers({ host: 'dashboard.uwumat9.com', 'cf-connecting-ip': '198.51.100.7' })
  state.shared = undefined
  vi.stubEnv('APP_URL', 'https://uwumat9.com')
  vi.stubEnv('DASHBOARD_URL', DASHBOARD)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('loginAction', () => {
  it('refuses an empty e-mail before anything else happens', async () => {
    expect(await loginAction(null, form({ email: '  ', password: TYPED }))).toEqual({
      ok: false,
      key: 'auth.err.email',
      mascotState: 'problem',
    })
    expect(state.db.calls).toEqual([])
  })

  it('signs in with the password and lands on the dashboard host', async () => {
    const email = someone()
    await expect(loginAction(null, form({ email: `  ${email} `, password: TYPED }))).rejects.toMatchObject(
      redirectedTo(`${DASHBOARD}/overview`),
    )
    expect(authCalls(state.db, 'signInWithPassword')).toEqual([
      { client: 'user', fn: 'auth.signInWithPassword', args: { email, password: TYPED } },
    ])
  })

  it('returns to the page the sign-in started from', async () => {
    await expect(
      loginAction(null, form({ email: someone(), password: TYPED, next: '/invite/9f2c' })),
    ).rejects.toMatchObject(redirectedTo(`${DASHBOARD}/invite/9f2c`))
  })

  it.each(['https://evil.example/overview', '//evil.example', '/\\evil.example', '/\t/evil.example', '/overview-evil', 'javascript:alert(1)'])(
    'never leaves the site, whatever `next` says: %j',
    async (next) => {
      await expect(loginAction(null, form({ email: someone(), password: TYPED, next }))).rejects.toMatchObject(
        redirectedTo(`${DASHBOARD}/overview`),
      )
    },
  )

  it('sends a magic link whose callback carries the landing page', async () => {
    const email = someone()
    expect(await loginAction(null, form({ mode: 'magic', email, next: '/invite/9f2c' }))).toEqual({
      ok: true,
      key: 'auth.magicSent',
      mascotState: 'email',
    })
    expect(authCalls(state.db, 'signInWithOtp')[0]?.args).toEqual({
      email,
      options: { emailRedirectTo: `${CALLBACK}?next=${encodeURIComponent('/invite/9f2c')}` },
    })
    expect(authCalls(state.db, 'signInWithPassword')).toEqual([])
  })

  it('sends an ordinary magic link to the plain callback', async () => {
    await loginAction(null, form({ mode: 'magic', email: someone() }))
    expect(authCalls(state.db, 'signInWithOtp')[0]?.args).toMatchObject({ options: { emailRedirectTo: CALLBACK } })
  })

  it.each([
    ['Email not confirmed', 'auth.err.notConfirmed', undefined],
    ['Invalid login credentials', 'auth.err.credentials', undefined],
    ['Request rate limit reached', 'auth.err.tooMany', undefined],
    ['Database error querying schema\n  at line 2', 'auth.err.signIn', { detail: isolate('Database error querying schema') }],
  ])('says what Supabase refused in terms the person can act on: %j', async (message, key, params) => {
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error: { message } }
    expect(await loginAction(null, form({ email: someone(), password: TYPED }))).toEqual({
      ok: false,
      key,
      ...(params ? { params } : {}),
      mascotState: 'problem',
    })
  })

  it.each([
    [{ code: 'invalid_credentials', message: 'Wording Supabase may change tomorrow' }, 'auth.err.credentials'],
    [{ code: 'email_not_confirmed', message: 'Wording Supabase may change tomorrow' }, 'auth.err.notConfirmed'],
    [{ code: 'email_address_invalid', message: 'Wording Supabase may change tomorrow' }, 'auth.err.emailInvalid'],
    [{ code: 'over_request_rate_limit', message: 'Wording Supabase may change tomorrow' }, 'auth.err.tooMany'],
  ])('reads Supabase’s code before its words: %j', async (error, key) => {
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error }
    expect(await loginAction(null, form({ email: someone(), password: TYPED }))).toEqual({
      ok: false,
      key,
      mascotState: 'problem',
    })
  })

  it('does not guess from the words once there is a code it does not know', async () => {
    const error = { code: 'unexpected_failure', message: 'Invalid response from the database' }
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error }
    expect(await loginAction(null, form({ email: someone(), password: TYPED }))).toEqual({
      ok: false,
      key: 'auth.err.signIn',
      params: { detail: isolate('Invalid response from the database') },
      mascotState: 'problem',
    })
  })

  it('stops the eleventh attempt for one e-mail from one address, without asking Supabase', async () => {
    const email = someone()
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
    for (let attempt = 0; attempt < 10; attempt++) {
      expect(await loginAction(null, form({ email, password: MISTYPED }))).toMatchObject({ key: 'auth.err.credentials' })
    }
    expect(await loginAction(null, form({ email, password: MISTYPED }))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(authCalls(state.db, 'signInWithPassword')).toHaveLength(10)
  })

  it('counts one e-mail in any letter case as the same person', async () => {
    const email = someone()
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
    for (let attempt = 0; attempt < 10; attempt++) await loginAction(null, form({ email, password: MISTYPED }))
    expect(await loginAction(null, form({ email: email.toUpperCase(), password: MISTYPED }))).toMatchObject({
      key: 'auth.err.tooMany',
    })
  })

  it('buys no extra tries with a forged X-Forwarded-For prefix', async () => {
    const email = someone()
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
    const fromBehindAProxy = (forged: string) =>
      new Headers({ host: 'dashboard.uwumat9.com', 'x-forwarded-for': `${forged}, 203.0.113.9` })
    for (let attempt = 0; attempt < 10; attempt++) {
      state.headers = fromBehindAProxy(`10.0.0.${attempt}`)
      await loginAction(null, form({ email, password: MISTYPED }))
    }
    state.headers = fromBehindAProxy('10.9.9.9')
    expect(await loginAction(null, form({ email, password: MISTYPED }))).toMatchObject({ key: 'auth.err.tooMany' })
  })

  it('takes the address from cf-connecting-ip, which a client cannot set', async () => {
    const email = someone()
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
    for (let attempt = 0; attempt < 10; attempt++) {
      state.headers = new Headers({ 'cf-connecting-ip': '198.51.100.20', 'x-forwarded-for': `10.0.0.${attempt}` })
      await loginAction(null, form({ email, password: MISTYPED }))
    }
    expect(await loginAction(null, form({ email, password: MISTYPED }))).toMatchObject({ key: 'auth.err.tooMany' })
    state.headers = new Headers({ 'cf-connecting-ip': '198.51.100.21' })
    expect(await loginAction(null, form({ email, password: MISTYPED }))).toMatchObject({ key: 'auth.err.credentials' })
  })

  it('on the Worker, also asks the location-wide limit — and a refusal there stops it before Supabase', async () => {
    const email = someone()
    const asked: string[] = []
    state.shared = { limit: async ({ key }) => (asked.push(key), { success: false }) }
    expect(await loginAction(null, form({ email, password: TYPED }))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(asked).toEqual([`login:${email}:198.51.100.7`])
    expect(authCalls(state.db, 'signInWithPassword')).toEqual([])
  })

  it('does not ask the location-wide limit once this isolate has already refused', async () => {
    const email = someone()
    state.db.auth.signInWithPassword = { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
    for (let attempt = 0; attempt < 10; attempt++) await loginAction(null, form({ email, password: MISTYPED }))
    let asked = 0
    state.shared = { limit: async () => (asked++, { success: true }) }
    expect(await loginAction(null, form({ email, password: MISTYPED }))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(asked).toBe(0)
  })

  it('lets people sign in when the location-wide limiter itself fails', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    state.shared = { limit: async () => Promise.reject(new Error('binding unavailable')) }
    const email = someone()
    await expect(loginAction(null, form({ email, password: TYPED }))).rejects.toMatchObject(redirectedTo(`${DASHBOARD}/overview`))
    expect(authCalls(state.db, 'signInWithPassword')).toHaveLength(1)
    expect(quiet.mock.calls.flat().join(' ')).not.toContain(email)
    quiet.mockRestore()
  })

  it('works on one host with no configured origins — the callback from the request, the landing relative', async () => {
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('DASHBOARD_URL', '')
    state.headers = new Headers({ host: 'localhost:3000' })
    await loginAction(null, form({ mode: 'magic', email: someone() }))
    expect(authCalls(state.db, 'signInWithOtp')[0]?.args).toMatchObject({
      options: { emailRedirectTo: 'http://localhost:3000/auth/callback' },
    })
    await expect(loginAction(null, form({ email: someone(), password: TYPED }))).rejects.toMatchObject(
      redirectedTo('/overview'),
    )
  })
})

describe('what one network may try, whatever e-mail it types', () => {
  const tooMany = { ok: false, key: 'auth.err.tooMany', mascotState: 'problem' }
  const signIn = (email: string) => loginAction(null, form({ email, password: MISTYPED }))
  const mails = {
    link: () => loginAction(null, form({ email: someone(), mode: 'magic' })),
    signup: () => signupAction(null, form({ email: someone(), password: TYPED, name: 'Mona' })),
    reset: () => forgotPasswordAction(null, form({ email: someone() })),
  }

  beforeEach(() => {
    state.db.auth.signInWithPassword = { data: {}, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } }
  })

  it('stops trying passwords on one account after another, and nobody else', async () => {
    for (let attempt = 0; attempt < 30; attempt++) expect(await signIn(someone())).toMatchObject({ key: 'auth.err.credentials' })
    expect(await signIn(someone())).toEqual(tooMany)
    expect(authCalls(state.db, 'signInWithPassword')).toHaveLength(30)
    comeFrom('198.51.100.8')
    expect(await signIn(someone())).toMatchObject({ key: 'auth.err.credentials' })
  })

  it('stops asking for mails after ten in an hour, whichever door asks', async () => {
    const asked = [mails.link, mails.signup, mails.reset, mails.link, mails.signup, mails.reset, mails.link, mails.signup, mails.reset, mails.link]
    for (const ask of asked) expect(await ask()).toMatchObject({ ok: true })
    const sent = state.db.calls.length
    for (const ask of Object.values(mails)) expect(await ask()).toEqual(tooMany)
    expect(state.db.calls).toHaveLength(sent)
  })

  it('counts guesses and mails apart: whoever used up the one may still ask for the other', async () => {
    for (let guess = 0; guess < 31; guess++) await signIn(someone())
    expect(await mails.link()).toMatchObject({ ok: true })
    comeFrom('198.51.100.8')
    for (let mail = 0; mail < 11; mail++) await mails.reset()
    expect(await signIn(someone())).toMatchObject({ key: 'auth.err.credentials' })
  })

  it('takes a whole IPv6 home for one network', async () => {
    for (let mail = 0; mail < 10; mail++) {
      comeFrom(`2001:db8:0:7::${mail + 1}`)
      await mails.reset()
    }
    comeFrom('2001:db8:0:7::ffff')
    expect(await mails.reset()).toEqual(tooMany)
  })

  it('asks its own count alone: the location’s, a few a minute, would shut out an office', async () => {
    const keys: string[] = []
    state.shared = { limit: async ({ key }) => ({ success: Boolean(keys.push(key)) }) }
    const email = someone()
    await signIn(email)
    expect(keys).toEqual([expect.stringContaining(email)])
  })
})

describe('an e-mail longer than any mailbox’s', () => {
  const endless = `${'x'.repeat(250)}@shop.example.com`
  const invalid = { ok: false, key: 'auth.err.emailInvalid', mascotState: 'problem' }

  it('is refused at every door, before it is counted or asked about', async () => {
    const asked: string[] = []
    state.shared = { limit: async ({ key }) => ({ success: Boolean(asked.push(key)) }) }
    expect(await loginAction(null, form({ email: endless, password: TYPED }))).toEqual(invalid)
    expect(await loginAction(null, form({ email: endless, mode: 'magic' }))).toEqual(invalid)
    expect(await signupAction(null, form({ email: endless, password: TYPED, name: 'Mona' }))).toEqual(invalid)
    expect(await forgotPasswordAction(null, form({ email: endless }))).toEqual(invalid)
    expect(state.db.calls).toEqual([])
    expect(asked).toEqual([])
  })
})

describe('the hour’s mails', () => {
  const refuse = (message: string) => {
    state.db.auth.resetPasswordForEmail = { data: {}, error: { code: 'over_email_send_rate_limit', message } }
  }

  it('are told of when they have run out, since then nobody gets one, and never with an e-mail in it', async () => {
    refuse('email rate limit exceeded')
    const email = someone()
    expect(await forgotPasswordAction(null, form({ email }))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(state.told).toEqual([['auth.sign-in', expect.not.stringContaining(email), 'error', { step: 'mail' }]])
  })

  it('are not told of when one person asked twice within the minute', async () => {
    refuse('For security purposes, you can only request this after 42 seconds.')
    expect(await forgotPasswordAction(null, form({ email: someone() }))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(state.told).toEqual([])
  })
})

describe('signupAction', () => {
  const valid = () => ({ email: someone(), password: TYPED, name: 'Nile Street Bakery' })

  it.each([
    [{ email: 'not-an-address' }, 'auth.err.emailInvalid', undefined],
    [{ password: TOO_SHORT }, 'pw.err.length', { min: 8, max: 72 }],
    [{ password: TOO_LONG }, 'pw.err.length', { min: 8, max: 72 }],
    [{ name: 'A' }, 'acct.err.name', undefined],
  ])('names the first field it cannot use: %j', async (override, key, params) => {
    expect(await signupAction(null, form({ ...valid(), ...override }))).toEqual({
      ok: false,
      key,
      ...(params ? { params } : {}),
      mascotState: 'problem',
    })
    expect(state.db.calls).toEqual([])
  })

  it('creates the account, names the organization after the person, and asks for the confirmation', async () => {
    const fields = valid()
    expect(await signupAction(null, form({ ...fields, next: '/invite/9f2c' }))).toEqual({
      ok: true,
      key: 'auth.signupSent',
      mascotState: 'email',
    })
    expect(authCalls(state.db, 'signUp')[0]?.args).toEqual({
      email: fields.email,
      password: fields.password,
      options: {
        emailRedirectTo: `${CALLBACK}?next=${encodeURIComponent('/invite/9f2c')}`,
        data: { display_name: fields.name, name: fields.name, org_name: fields.name },
      },
    })
  })

  it('says so when the address already has an account (Supabase answers with no identities)', async () => {
    state.db.auth.signUp = { data: { user: { id: 'u-old', identities: [] }, session: null }, error: null }
    expect(await signupAction(null, form(valid()))).toMatchObject({ ok: false, key: 'auth.err.registered' })
  })

  it('goes straight to the page it started from when confirmations are off', async () => {
    state.db.auth.signUp = { data: { user: { id: 'u-new', identities: [{ id: 'i' }] }, session: { access_token: 's' } }, error: null }
    await expect(signupAction(null, form({ ...valid(), next: '/invite/9f2c' }))).rejects.toMatchObject(
      redirectedTo(`${DASHBOARD}/invite/9f2c`),
    )
  })

  it.each([
    ['User already registered', 'auth.err.registered', undefined],
    ['Password should be at least 6 characters.', 'pw.err.weak', undefined],
    ['Email rate limit exceeded', 'auth.err.tooMany', undefined],
    ['Database error saving new user', 'auth.err.signUp', { detail: isolate('Database error saving new user') }],
  ])('says what Supabase refused: %j', async (message, key, params) => {
    state.db.auth.signUp = { data: { user: null, session: null }, error: { message } }
    expect(await signupAction(null, form(valid()))).toEqual({
      ok: false,
      key,
      ...(params ? { params } : {}),
      mascotState: 'problem',
    })
  })

  it.each([
    [{ code: 'user_already_exists', message: 'Wording Supabase may change tomorrow' }, 'auth.err.registered'],
    [{ code: 'email_exists', message: 'Wording Supabase may change tomorrow' }, 'auth.err.registered'],
    [{ code: 'weak_password', message: 'Wording Supabase may change tomorrow' }, 'pw.err.weak'],
    [{ code: 'over_email_send_rate_limit', message: 'Wording Supabase may change tomorrow' }, 'auth.err.tooMany'],
  ])('reads Supabase’s code before its words: %j', async (error, key) => {
    state.db.auth.signUp = { data: { user: null, session: null }, error }
    expect(await signupAction(null, form(valid()))).toEqual({ ok: false, key, mascotState: 'problem' })
  })

  it('does not call a database failure a weak password because its words mention one', async () => {
    const error = { code: 'unexpected_failure', message: 'Database error saving password hash' }
    state.db.auth.signUp = { data: { user: null, session: null }, error }
    expect(await signupAction(null, form(valid()))).toEqual({
      ok: false,
      key: 'auth.err.signUp',
      params: { detail: isolate('Database error saving password hash') },
      mascotState: 'problem',
    })
  })

  it('allows five sign-ups for one e-mail from one address in ten minutes', async () => {
    const fields = valid()
    state.db.auth.signUp = { data: { user: null, session: null }, error: { message: 'Email rate limit exceeded' } }
    for (let attempt = 0; attempt < 5; attempt++) await signupAction(null, form(fields))
    state.db.auth.signUp = undefined
    expect(await signupAction(null, form(fields))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(authCalls(state.db, 'signUp')).toHaveLength(5)
  })
})

describe('forgotPasswordAction', () => {
  it.each(['', '   ', 'not-an-address'])('refuses something that is not an address: %j', async (email) => {
    expect(await forgotPasswordAction(null, form({ email }))).toMatchObject({ ok: false, key: 'auth.err.emailInvalid' })
    expect(state.db.calls).toEqual([])
  })

  it('sends a reset whose link lands on the page that sets the new password', async () => {
    const email = someone()
    expect(await forgotPasswordAction(null, form({ email }))).toEqual({ ok: true, key: 'auth.resetSent', mascotState: 'email' })
    expect(authCalls(state.db, 'resetPasswordForEmail')[0]?.args).toEqual({
      email,
      options: { redirectTo: `${CALLBACK}?next=${encodeURIComponent('/account/password')}` },
    })
  })

  it('says to wait when Supabase has sent too many e-mails', async () => {
    state.db.auth.resetPasswordForEmail = { data: {}, error: { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' } }
    expect(await forgotPasswordAction(null, form({ email: someone() }))).toMatchObject({ ok: false, key: 'auth.err.tooMany' })
  })

  it('allows five resets for one e-mail from one address in ten minutes', async () => {
    const email = someone()
    for (let attempt = 0; attempt < 5; attempt++) await forgotPasswordAction(null, form({ email }))
    expect(await forgotPasswordAction(null, form({ email }))).toMatchObject({ key: 'auth.err.tooMany' })
    expect(authCalls(state.db, 'resetPasswordForEmail')).toHaveLength(5)
  })
})

describe('googleOAuthAction', () => {
  const GOOGLE_CLIENT = 'client-123.apps.googleusercontent.com'
  const GOOGLE_CALLBACK = `${DASHBOARD}/auth/google/callback`

  beforeEach(() => {
    vi.stubEnv('YOUTUBE_OAUTH_CLIENT_ID', GOOGLE_CLIENT)
    vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', 'secret-for-tests')
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(new Uint8Array(32).fill(7)).toString('base64'))
  })

  /** Where the action sent the browser, as a URL. */
  async function startedAt(fields: Record<string, string>): Promise<URL> {
    const thrown = await googleOAuthAction(form(fields)).then(
      () => null,
      (error: unknown) => error,
    )
    if (!(thrown instanceof state.Redirected)) throw new Error('the action did not redirect')
    return new URL(thrown.url, DASHBOARD)
  }

  it('sends the browser to Google itself, coming back to our own domain, without asking Supabase', async () => {
    const url = await startedAt({ next: '/invite/9f2c' })
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('client_id')).toBe(GOOGLE_CLIENT)
    expect(url.searchParams.get('redirect_uri')).toBe(GOOGLE_CALLBACK)
    expect(url.searchParams.get('scope')).toBe('openid email profile')
    expect(authCalls(state.db, 'signInWithOAuth')).toHaveLength(0)
  })

  it('seals the state for the callback alone, in a cookie no script can read', async () => {
    await startedAt({ next: '/invite/9f2c' })
    const cookie = state.cookiesSet.get('uwu_google_signin')
    expect(cookie?.value.length).toBeGreaterThan(40)
    expect(cookie?.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/auth/google', maxAge: 600 })
  })

  it('sends nobody anywhere while Google sign-in is switched off in Supabase, and says why on the sign-in page', async () => {
    state.google = 'off'
    await expect(googleOAuthAction(form({ next: '/invite/9f2c' }))).rejects.toMatchObject(redirectedTo('/login?error=google_off&next=%2Finvite%2F9f2c'))
    expect(state.cookiesSet.size).toBe(0)
  })

  it('keeps the invitation when the Google client is not set up here either', async () => {
    vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', '')
    await expect(googleOAuthAction(form({ next: '/invite/9f2c' }))).rejects.toMatchObject(redirectedTo('/login?error=google_off&next=%2Finvite%2F9f2c'))
  })

  it('says Google is off when the Google client is not set up on this installation', async () => {
    vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', '')
    state.told = []
    await expect(googleOAuthAction(form({}))).rejects.toMatchObject(redirectedTo('/login?error=google_off'))
    expect(state.told).toEqual([['auth.setup', expect.stringContaining('YOUTUBE_OAUTH_CLIENT_SECRET'), 'error']])
  })

  it('still tries when Supabase Auth could not say whether Google is on', async () => {
    state.google = 'unknown'
    expect((await startedAt({})).hostname).toBe('accounts.google.com')
  })

  it('keeps a foreign `next` out of what the callback will land on', async () => {
    const { readGoogleReturn } = await import('@/lib/auth/google-sign-in')
    const url = await startedAt({ next: '//evil.example' })
    const sealed = state.cookiesSet.get('uwu_google_signin')?.value
    const back = readGoogleReturn(new URL(`${GOOGLE_CALLBACK}?code=c&state=${url.searchParams.get('state') ?? ''}`), sealed)
    expect(back).toMatchObject({ next: '/overview' })
  })
})

describe('a password reset the sign-in service refuses', () => {
  it('says the link was not sent, never that a sign-in failed', async () => {
    state.db.auth.resetPasswordForEmail = { data: {}, error: { code: 'unexpected_failure', message: 'Database error' } }
    expect(await forgotPasswordAction(null, form({ email: someone() }))).toMatchObject({ ok: false, key: 'auth.err.reset', params: { detail: isolate('Database error') } })
  })
})

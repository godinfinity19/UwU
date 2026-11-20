'use server'

import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { fail, succeed, type ActionResult } from '@/lib/action-result'
import {
  GOOGLE_SIGN_IN_CALLBACK,
  GOOGLE_SIGN_IN_COOKIE,
  GOOGLE_SIGN_IN_PATH,
  GOOGLE_SIGN_IN_TTL_MS,
  openGoogleSignIn,
} from '@/lib/auth/google-sign-in'
import { callbackUrl, landingPath } from '@/lib/auth/landing'
import { googleSignInState } from '@/lib/auth/providers'
import { SIGN_IN_ERRORS } from '@/lib/auth/sign-in-errors'
import { isProduction, youtubeSettings } from '@/lib/env'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordSchema } from '@/lib/auth/password'
import { AUTH_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter'
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit'
import type { MessageKey, Params } from '@/lib/messages'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { isolate, oneLine } from '@/lib/text'
import { dashboardUrl } from '@/lib/urls'
import type { UwuState } from '@/components/uwu/Uwu'

/**
 * What the sign-in, sign-up and recovery forms show: a message KEY (the form
 * renders it in the reader's language — ADR-057) and the mascot's pose.
 */
export type LoginState = (ActionResult & { readonly mascotState?: UwuState }) | null

/**
 * Per e-mail and address, in this isolate. The Workers binding adds a
 * one-minute limit shared across the location (`ratelimits` in the Wrangler files, ISSUES `SEC-6`).
 */
const LOGIN_POLICY: RateLimitPolicy = { limit: 10, windowMs: 5 * 60 * 1000 }
const SIGNUP_POLICY: RateLimitPolicy = { limit: 5, windowMs: 10 * 60 * 1000 }
const RESET_POLICY: RateLimitPolicy = { limit: 5, windowMs: 10 * 60 * 1000 }
/** Where a reset e-mail lands: the page that actually sets the new password (BUG-9). */
const RESET_LANDING = '/account/password'

const problem = (key: MessageKey, params?: Params): LoginState => ({ ...fail(key, params), mascotState: 'problem' })
const sentToInbox = (key: MessageKey): LoginState => ({ ...succeed(key), mascotState: 'email' })

/**
 * Sends the browser to Google's own dialog, which comes back to the dashboard
 * (`/auth/google/callback`), never to Supabase's domain: that would put a domain
 * we cannot prove is ours into the Google project under verification (INF-30,
 * `lib/auth/google-sign-in.ts`). The landing page (`next`, checked by
 * `landingPath`) waits sealed with the state for the callback alone. While
 * Google is switched off in Supabase Auth, or the company's Google client is not
 * set up here, it sends nobody anywhere and the sign-in page says so (BUG-34).
 */
export async function googleOAuthAction(formData: FormData): Promise<void> {
  if ((await googleSignInState()) === 'off') redirect(`/login?error=${SIGN_IN_ERRORS.googleOff}`)
  // one Google client for the company: the sign-in uses YouTube's, on the domain Google verified
  const app = youtubeSettings()
  if (!app.ok) {
    console.error(`[auth] Google sign-in is not set up on this installation: ${app.missing.join(', ')} missing`)
    redirect(`/login?error=${SIGN_IN_ERRORS.googleOff}`)
  }
  const origin = dashboardUrl() || (await getOrigin())
  const started = await openGoogleSignIn({
    clientId: app.clientId,
    redirectUri: `${origin}${GOOGLE_SIGN_IN_CALLBACK}`,
    next: landingPath(formData.get('next')),
  })
  const jar = await cookies()
  jar.set(GOOGLE_SIGN_IN_COOKIE, started.sealed, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: GOOGLE_SIGN_IN_PATH,
    maxAge: GOOGLE_SIGN_IN_TTL_MS / 1000,
  })
  redirect(started.url)
}

/**
 * Server-side login. The browser only posts to this same-origin action, so
 * authentication never depends on the browser resolving Supabase's domain — the
 * server reaches Supabase over the resilient (forced-DNS + retry) client.
 * Handles both password and magic-link modes.
 */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const mode = String(formData.get('mode') ?? 'password')
  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const landing = landingPath(formData.get('next'))

  if (!email) return problem('auth.err.email')

  // Brute-force guardrail (Constitution §8).
  if (!(await underLimits('login', email, LOGIN_POLICY))) return problem('auth.err.tooMany')

  const supabase = await createSupabaseServerClient()
  const callbackOrigin = dashboardUrl() || (await getOrigin())

  if (mode === 'magic') {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl(callbackOrigin, landing) },
    })
    return error ? signInRefusal(error) : sentToInbox('auth.magicSent')
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return signInRefusal(error)

  redirect(`${dashboardUrl()}${landing}`)
}

const signupSchema = z.object({
  email: z.string().trim().email(),
  password: passwordSchema,
  name: z.string().trim().min(2).max(80),
})

/** The first field a sign-up form got wrong, as the message that says how to fix it. */
const SIGNUP_FIELD_PROBLEM: Readonly<Record<keyof z.infer<typeof signupSchema>, { key: MessageKey; params?: Params }>> = {
  email: { key: 'auth.err.emailInvalid' },
  password: { key: 'pw.err.length', params: { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH } },
  name: { key: 'acct.err.name' },
}

function signupProblem(error: z.ZodError): LoginState {
  const field = error.issues[0]?.path[0]
  const known = field === 'email' || field === 'password' || field === 'name' ? SIGNUP_FIELD_PROBLEM[field] : undefined
  return known ? problem(known.key, known.params) : problem('err.invalid')
}

/**
 * Server-side signup (email + password). Same guardrails as login: validated
 * with zod at the boundary and rate-limited per email+IP. If email confirmation
 * is enabled in Supabase, the caller shows a "check your inbox" state; when
 * auto-confirm is on, the session is live and we go straight to the dashboard.
 */
export async function signupAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = signupSchema.safeParse({
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
    name: String(formData.get('name') ?? ''),
  })
  if (!parsed.success) return signupProblem(parsed.error)
  const { email, password, name } = parsed.data
  const landing = landingPath(formData.get('next'))

  if (!(await underLimits('signup', email, SIGNUP_POLICY))) return problem('auth.err.tooMany')

  const supabase = await createSupabaseServerClient()
  const callbackOrigin = dashboardUrl() || (await getOrigin())
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: callbackUrl(callbackOrigin, landing),
      data: { display_name: name, name, org_name: name },
    },
  })
  if (error) return signUpRefusal(error)

  // With confirmations enabled, Supabase "succeeds" for an existing email but
  // returns a user with no identities — surface it instead of a silent no-op.
  if (data.user && data.user.identities?.length === 0) return problem('auth.err.registered')

  // Auto-confirm is on → session is live, go straight to where the sign-up started.
  if (data.session) redirect(`${dashboardUrl()}${landing}`)

  return sentToInbox('auth.signupSent')
}

/**
 * Server-side password reset request via Supabase (`resetPasswordForEmail`).
 */
export async function forgotPasswordAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get('email') ?? '').trim()
  if (!email || !email.includes('@')) return problem('auth.err.emailInvalid')

  if (!(await underLimits('reset', email, RESET_POLICY))) return problem('auth.err.tooMany')

  const supabase = await createSupabaseServerClient()
  const callbackOrigin = dashboardUrl() || (await getOrigin())
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: callbackUrl(callbackOrigin, RESET_LANDING),
  })

  return error ? signInRefusal(error) : sentToInbox('auth.resetSent')
}

/**
 * The limiter's key. On Cloudflare the client's address is `cf-connecting-ip`,
 * which the edge sets and a client cannot. `x-forwarded-for` is the fallback
 * only, and only its LAST hop: Cloudflare appends the real address to whatever
 * the client sent, so keying on the whole header let anyone rotate a fake
 * prefix and reset their own limit.
 */
async function underLimits(action: string, email: string, policy: RateLimitPolicy): Promise<boolean> {
  return withinLimits(await rateLimitKey(action, email), policy, sharedLimiter(AUTH_LIMITER))
}

async function rateLimitKey(action: string, email: string): Promise<string> {
  const h = await headers()
  const forwarded = h.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  const clientId = h.get('cf-connecting-ip') ?? forwarded ?? 'local'
  return `${action}:${email.toLowerCase()}:${clientId}`
}

async function getOrigin(): Promise<string> {
  const h = await headers()
  const host = h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

/** An error from Supabase Auth: the code it sends (`@supabase/auth-js` `ErrorCode`) and its English line. */
type AuthRefusal = { readonly code?: string; readonly message: string }

const TOO_MANY: readonly (readonly [string, MessageKey])[] = [
  ['over_request_rate_limit', 'auth.err.tooMany'],
  ['over_email_send_rate_limit', 'auth.err.tooMany'],
]

/** Sign-in, magic-link and reset refusals the person can act on, by code. */
const SIGN_IN_REFUSALS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['invalid_credentials', 'auth.err.credentials'],
  ['email_not_confirmed', 'auth.err.notConfirmed'],
  ['email_address_invalid', 'auth.err.emailInvalid'],
  ...TOO_MANY,
])

/** Sign-up refusals the person can act on, by code. */
const SIGN_UP_REFUSALS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['user_already_exists', 'auth.err.registered'],
  ['email_exists', 'auth.err.registered'],
  ['weak_password', 'pw.err.weak'],
  ['email_address_invalid', 'auth.err.emailInvalid'],
  ...TOO_MANY,
])

/**
 * What Supabase Auth refused, as a message the person can act on: by its code —
 * never by its wording — when it sent one. Only an error without a code (an old
 * server, a network failure on the way) is read by its words, as these forms
 * always did. Anything else is passed on as Supabase's own line: English inside
 * a sentence in either language, so it is isolated and an Arabic sentence keeps
 * its order around it.
 */
function refusal(
  error: AuthRefusal,
  known: ReadonlyMap<string, MessageKey>,
  byWording: (lower: string) => MessageKey | undefined,
  fallback: MessageKey,
): LoginState {
  const key = error.code ? known.get(error.code) : byWording(error.message.toLowerCase())
  return key ? problem(key) : problem(fallback, { detail: isolate(oneLine(error.message)) })
}

function signInRefusal(error: AuthRefusal): LoginState {
  return refusal(error, SIGN_IN_REFUSALS, (m) => {
    if (m.includes('not confirmed')) return 'auth.err.notConfirmed'
    if (m.includes('invalid')) return 'auth.err.credentials'
    if (m.includes('rate') || m.includes('too many')) return 'auth.err.tooMany'
    return undefined
  }, 'auth.err.signIn')
}

function signUpRefusal(error: AuthRefusal): LoginState {
  return refusal(error, SIGN_UP_REFUSALS, (m) => {
    if (m.includes('already registered') || m.includes('already exists')) return 'auth.err.registered'
    if (m.includes('password')) return 'pw.err.weak'
    if (m.includes('rate') || m.includes('too many')) return 'auth.err.tooMany'
    return undefined
  }, 'auth.err.signUp')
}

'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { callbackUrl, landingPath } from '@/lib/auth/landing'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/lib/auth/password'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/guardrails/rate-limit'
import { readLocale } from '@/lib/locale-server'
import { dashboardUrl } from '@/lib/urls'
import type { UwuState } from '@/components/uwu/Uwu'

export type LoginState = {
  ok: boolean
  message: string
  mascotState?: UwuState
} | null

const LOGIN_LIMIT = 10
const LOGIN_WINDOW_MS = 5 * 60 * 1000
const SIGNUP_LIMIT = 5
const SIGNUP_WINDOW_MS = 10 * 60 * 1000
const RESET_LIMIT = 5
const RESET_WINDOW_MS = 10 * 60 * 1000
/** Where a reset e-mail lands: the page that actually sets the new password (BUG-9). */
const RESET_LANDING = '/account/password'

async function isArLocale(): Promise<boolean> {
  return (await readLocale()) === 'ar'
}

/**
 * Initiates Supabase Google OAuth flow on the server and redirects the user
 * to Google's consent screen. Upon completion, Google redirects back to
 * `/auth/callback`, which exchanges the PKCE code and lands on the page the
 * sign-in started from (`next`, checked by `landingPath`) or the overview.
 */
export async function googleOAuthAction(formData: FormData): Promise<void> {
  const supabase = await createSupabaseServerClient()
  const origin = dashboardUrl() || (await getOrigin())
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: callbackUrl(origin, landingPath(formData.get('next'))),
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  })

  if (error || !data?.url) {
    redirect('/login?error=google_oauth')
  }

  redirect(data.url)
}

/**
 * Server-side login. The browser only posts to this same-origin action, so
 * authentication never depends on the browser resolving Supabase's domain — the
 * server reaches Supabase over the resilient (forced-DNS + retry) client.
 * Handles both password and magic-link modes.
 */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const isAr = await isArLocale()
  const mode = String(formData.get('mode') ?? 'password')
  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const landing = landingPath(formData.get('next'))

  if (!email) {
    return {
      ok: false,
      message: isAr ? 'اكتب البريد الإلكتروني.' : 'Please enter your email address.',
      mascotState: 'problem',
    }
  }

  // Brute-force guardrail (Constitution §8).
  const limit = rateLimit(await rateLimitKey('login', email), LOGIN_LIMIT, LOGIN_WINDOW_MS)
  if (!limit.allowed) {
    return {
      ok: false,
      message: isAr
        ? 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
        : 'Too many attempts — please wait a moment and try again.',
      mascotState: 'problem',
    }
  }

  const supabase = await createSupabaseServerClient()
  const callbackOrigin = dashboardUrl() || (await getOrigin())

  if (mode === 'magic') {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl(callbackOrigin, landing) },
    })
    if (error) {
      return {
        ok: false,
        message: friendlyLoginError(error.message, isAr),
        mascotState: 'problem',
      }
    }
    return {
      ok: true,
      message: isAr
        ? 'أرسلنا إليك رابط دخول فوري على بريدك الإلكتروني — افتح الرسالة واضغط على الرابط ✉️'
        : 'We sent an instant sign-in link to your email — open your inbox and click the link ✉️',
      mascotState: 'email',
    }
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) {
    return {
      ok: false,
      message: friendlyLoginError(error.message, isAr),
      mascotState: 'problem',
    }
  }

  redirect(`${dashboardUrl()}${landing}`)
}

function buildSignupSchema(isAr: boolean) {
  return z.object({
    email: z
      .string()
      .trim()
      .email(isAr ? 'اكتب بريدًا إلكترونيًا صحيحًا.' : 'Please enter a valid email address.'),
    password: z
      .string()
      .min(
        PASSWORD_MIN_LENGTH,
        isAr
          ? `يجب أن تكون كلمة السر ${PASSWORD_MIN_LENGTH} أحرف على الأقل.`
          : `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
      )
      .max(
        PASSWORD_MAX_LENGTH,
        isAr
          ? `كلمة السر أطول من ${PASSWORD_MAX_LENGTH} حرفًا — اختصرها.`
          : `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
      ),
    name: z
      .string()
      .trim()
      .min(2, isAr ? 'اكتب اسمك.' : 'Please enter your name.')
      .max(80, isAr ? 'الاسم طويل جدًا.' : 'Name is too long.'),
  })
}

/**
 * Server-side signup (email + password). Same guardrails as login: validated
 * with zod at the boundary and rate-limited per email+IP. If email confirmation
 * is enabled in Supabase, the caller shows a "check your inbox" state; when
 * auto-confirm is on, the session is live and we go straight to the dashboard.
 */
export async function signupAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const isAr = await isArLocale()
  const parsed = buildSignupSchema(isAr).safeParse({
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
    name: String(formData.get('name') ?? ''),
  })
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? (isAr ? 'بيانات غير صالحة.' : 'Invalid form details.'),
      mascotState: 'problem',
    }
  }
  const { email, password, name } = parsed.data
  const landing = landingPath(formData.get('next'))

  const limit = rateLimit(await rateLimitKey('signup', email), SIGNUP_LIMIT, SIGNUP_WINDOW_MS)
  if (!limit.allowed) {
    return {
      ok: false,
      message: isAr
        ? 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
        : 'Too many attempts — please wait a moment and try again.',
      mascotState: 'problem',
    }
  }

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
  if (error) {
    return {
      ok: false,
      message: friendlySignupError(error.message, isAr),
      mascotState: 'problem',
    }
  }

  // With confirmations enabled, Supabase "succeeds" for an existing email but
  // returns a user with no identities — surface it instead of a silent no-op.
  if (data.user && data.user.identities?.length === 0) {
    return {
      ok: false,
      message: isAr
        ? 'هذا البريد مسجّل بالفعل — سجّل دخولك بدلًا من إنشاء حساب.'
        : 'This email is already registered — please sign in instead.',
      mascotState: 'problem',
    }
  }

  // Auto-confirm is on → session is live, go straight to where the sign-up started.
  if (data.session) redirect(`${dashboardUrl()}${landing}`)

  return {
    ok: true,
    message: isAr
      ? 'تم إنشاء الحساب بنجاح! راجع بريدك واضغط على رابط التأكيد لتفعيل حسابك ✉️'
      : 'Account created! Check your inbox and click the confirmation link to activate your account ✉️',
    mascotState: 'email',
  }
}

/**
 * Server-side password reset request via Supabase (`resetPasswordForEmail`).
 */
export async function forgotPasswordAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const isAr = await isArLocale()
  const email = String(formData.get('email') ?? '').trim()
  if (!email || !email.includes('@')) {
    return {
      ok: false,
      message: isAr ? 'اكتب بريدًا إلكترونيًا صحيحًا.' : 'Please enter a valid email address.',
      mascotState: 'problem',
    }
  }

  const limit = rateLimit(await rateLimitKey('reset', email), RESET_LIMIT, RESET_WINDOW_MS)
  if (!limit.allowed) {
    return {
      ok: false,
      message: isAr
        ? 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
        : 'Too many attempts — please wait a moment and try again.',
      mascotState: 'problem',
    }
  }

  const supabase = await createSupabaseServerClient()
  const callbackOrigin = dashboardUrl() || (await getOrigin())
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: callbackUrl(callbackOrigin, RESET_LANDING),
  })

  if (error) {
    return {
      ok: false,
      message: friendlyLoginError(error.message, isAr),
      mascotState: 'problem',
    }
  }

  return {
    ok: true,
    message: isAr
      ? 'إن كان هناك حساب مرتبط بهذا البريد، فقد أرسلنا إليك رابط استعادة كلمة السر — راجع صندوق الوارد ✉️'
      : 'If an account is linked to this email, we have sent a password reset link — please check your inbox ✉️',
    mascotState: 'email',
  }
}

/**
 * The limiter's key. On Cloudflare the client's address is `cf-connecting-ip`,
 * which the edge sets and a client cannot. `x-forwarded-for` is the fallback
 * only, and only its LAST hop: Cloudflare appends the real address to whatever
 * the client sent, so keying on the whole header let anyone rotate a fake
 * prefix and reset their own limit.
 */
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

function friendlyLoginError(message: string, isAr: boolean): string {
  const m = message.toLowerCase()
  if (m.includes('not confirmed')) {
    return isAr
      ? 'الحساب غير مؤكَّد. راجع بريدك وفعّله من رابط التأكيد، أو ادخل برابط البريد.'
      : 'Your email is not confirmed yet. Check your inbox for the confirmation link, or sign in via Magic Link.'
  }
  if (m.includes('invalid')) {
    return isAr ? 'البريد أو كلمة السر غير صحيحة.' : 'Invalid email or password.'
  }
  if (m.includes('rate') || m.includes('too many')) {
    return isAr
      ? 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
      : 'Too many attempts — please wait a moment and try again.'
  }
  return isAr ? `فشل الدخول: ${message}` : `Sign-in failed: ${message}`
}

function friendlySignupError(message: string, isAr: boolean): string {
  const m = message.toLowerCase()
  if (m.includes('already registered') || m.includes('already exists')) {
    return isAr
      ? 'هذا البريد مسجّل بالفعل — سجّل دخولك بدلًا من إنشاء حساب.'
      : 'This email is already registered — please sign in instead.'
  }
  if (m.includes('password')) {
    return isAr
      ? `كلمة السر ضعيفة — استخدم ${PASSWORD_MIN_LENGTH} أحرف على الأقل.`
      : `Weak password — use at least ${PASSWORD_MIN_LENGTH} characters.`
  }
  if (m.includes('rate') || m.includes('too many')) {
    return isAr
      ? 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
      : 'Too many attempts — please wait a moment and try again.'
  }
  return isAr ? `فشل إنشاء الحساب: ${message}` : `Signup failed: ${message}`
}


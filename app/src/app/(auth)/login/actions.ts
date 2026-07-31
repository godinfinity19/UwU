'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/guardrails/rate-limit'
import { dashboardUrl } from '@/lib/urls'

export type LoginState = { ok: boolean; message: string } | null

const LOGIN_LIMIT = 10
const LOGIN_WINDOW_MS = 5 * 60 * 1000
const SIGNUP_LIMIT = 5
const SIGNUP_WINDOW_MS = 10 * 60 * 1000
const PASSWORD_MIN_LENGTH = 8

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

  if (!email) return { ok: false, message: 'اكتب البريد الإلكتروني.' }

  // Brute-force guardrail (Constitution §8).
  const limit = rateLimit(rateLimitKey('login', email), LOGIN_LIMIT, LOGIN_WINDOW_MS)
  if (!limit.allowed) {
    return { ok: false, message: 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.' }
  }

  const supabase = createSupabaseServerClient()

  if (mode === 'magic') {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${getOrigin()}/auth/callback` },
    })
    if (error) return { ok: false, message: friendlyLoginError(error.message) }
    return { ok: true, message: 'أرسلنا إليك رابط دخول على بريدك ✉️' }
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { ok: false, message: friendlyLoginError(error.message) }

  // Absolute: this action runs on the APEX, and the dashboard is another host.
  redirect(`${dashboardUrl()}/overview`)
}

const signupSchema = z.object({
  email: z.string().trim().email('اكتب بريدًا إلكترونيًا صحيحًا.'),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `يجب أن تكون كلمة السر ${PASSWORD_MIN_LENGTH} أحرف على الأقل.`),
  /**
   * The signup form has ALWAYS rendered this field as required, and this action
   * has always thrown it away — it parsed `{email, password}` and never passed
   * `options.data`, so `handle_new_user` had nothing to read and derived a name
   * from the email's local part instead. Every account in the database is named
   * after the left half of its address because of that.
   *
   * It matters more now than it did: since migration 0013 signup also CREATES an
   * organization, and an agency called "godinfinity19" is a worse first
   * impression than a person called that.
   */
  name: z.string().trim().min(2, 'اكتب اسمك.').max(80, 'الاسم طويل جدًا.'),
})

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
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }
  }
  const { email, password, name } = parsed.data

  const limit = rateLimit(rateLimitKey('signup', email), SIGNUP_LIMIT, SIGNUP_WINDOW_MS)
  if (!limit.allowed) {
    return { ok: false, message: 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.' }
  }

  const supabase = createSupabaseServerClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${getOrigin()}/auth/callback`,
      /* Lands in `auth.users.raw_user_meta_data`, which is the ONLY channel the
         `handle_new_user` trigger can read — it runs inside Supabase's auth
         transaction, before any of our code sees the account. Migration 0013
         reads `display_name` for the person and `org_name` for their first
         agency; both default to this one field until onboarding asks separately. */
      data: { display_name: name, name, org_name: name },
    },
  })
  if (error) return { ok: false, message: friendlySignupError(error.message) }

  // With confirmations enabled, Supabase "succeeds" for an existing email but
  // returns a user with no identities — surface it instead of a silent no-op.
  if (data.user && data.user.identities?.length === 0) {
    return { ok: false, message: 'هذا البريد مسجّل بالفعل — سجّل دخولك بدلًا من إنشاء حساب.' }
  }

  // Auto-confirm is on → session is live, go straight to the dashboard.
  if (data.session) redirect(`${dashboardUrl()}/overview`)

  return {
    ok: true,
    message: 'تم إنشاء الحساب! 🎉 راجع بريدك واضغط على رابط التأكيد لتفعيل حسابك ✉️',
  }
}

function rateLimitKey(action: string, email: string): string {
  const clientId = headers().get('x-forwarded-for') ?? 'local'
  return `${action}:${email.toLowerCase()}:${clientId}`
}

function getOrigin(): string {
  const h = headers()
  const host = h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

function friendlyLoginError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('not confirmed')) {
    return 'الحساب غير مؤكَّد. راجع بريدك وفعّله من رابط التأكيد، أو ادخل برابط البريد.'
  }
  if (m.includes('invalid')) return 'البريد أو كلمة السر غير صحيحة.'
  if (m.includes('rate') || m.includes('too many')) {
    return 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
  }
  return `فشل الدخول: ${message}`
}

function friendlySignupError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('already registered') || m.includes('already exists')) {
    return 'هذا البريد مسجّل بالفعل — سجّل دخولك بدلًا من إنشاء حساب.'
  }
  if (m.includes('password')) {
    return `كلمة السر ضعيفة — استخدم ${PASSWORD_MIN_LENGTH} أحرف على الأقل.`
  }
  if (m.includes('rate') || m.includes('too many')) {
    return 'محاولات كثيرة جدًا — انتظر قليلًا وحاول مرة أخرى.'
  }
  return `فشل إنشاء الحساب: ${message}`
}

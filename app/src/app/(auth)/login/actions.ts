'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/guardrails/rate-limit'

export type LoginState = { ok: boolean; message: string } | null

const LOGIN_LIMIT = 10
const LOGIN_WINDOW_MS = 5 * 60 * 1000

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

  if (!email) return { ok: false, message: 'اكتب الإيميل.' }

  // Brute-force guardrail (Constitution §8).
  const clientId = headers().get('x-forwarded-for') ?? 'local'
  const limit = rateLimit(`login:${email.toLowerCase()}:${clientId}`, LOGIN_LIMIT, LOGIN_WINDOW_MS)
  if (!limit.allowed) {
    return { ok: false, message: 'محاولات كتير أوي — استنى شوية وحاول تاني.' }
  }

  const supabase = createSupabaseServerClient()

  if (mode === 'magic') {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${getOrigin()}/auth/callback` },
    })
    if (error) return { ok: false, message: friendly(error.message) }
    return { ok: true, message: 'بعتنا لك رابط دخول على الإيميل ✉️' }
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { ok: false, message: friendly(error.message) }

  redirect('/overview')
}

function getOrigin(): string {
  const h = headers()
  const host = h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

function friendly(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('not confirmed')) {
    return 'الحساب مش مؤكَّد. فعّل "Auto Confirm" للمستخدم في Supabase، أو ادخل برابط الإيميل.'
  }
  if (m.includes('invalid')) return 'الإيميل أو كلمة السر غير صحيحة.'
  if (m.includes('rate') || m.includes('too many')) {
    return 'محاولات كتير أوي — استنى شوية وحاول تاني.'
  }
  return `فشل الدخول: ${message}`
}

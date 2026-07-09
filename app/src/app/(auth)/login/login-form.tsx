'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2, LogIn, Mail } from 'lucide-react'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { isSupabaseConfigured } from '@/lib/env'

type Mode = 'password' | 'magic'

export function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const [mode, setMode] = useState<Mode>('password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(
    params.get('error') ? 'حصل خطأ في تسجيل الدخول، جرّب تاني.' : null,
  )
  const configured = isSupabaseConfigured()

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!configured) return
    setLoading(true)
    setMessage(null)
    const supabase = createSupabaseBrowserClient()

    if (mode === 'magic') {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      })
      setLoading(false)
      setMessage(error ? error.message : 'بعتنا لك رابط دخول على الإيميل ✉️')
      return
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (error) {
      const reason = error.message.toLowerCase()
      if (reason.includes('not confirmed')) {
        setMessage('الحساب مش مؤكَّد. فعّل "Auto Confirm" للمستخدم في Supabase، أو ادخل برابط الإيميل.')
      } else if (reason.includes('invalid')) {
        setMessage('الإيميل أو كلمة السر غير صحيحة.')
      } else {
        setMessage(`فشل الدخول: ${error.message}`)
      }
      return
    }
    router.push(params.get('redirectedFrom') ?? '/overview')
    router.refresh()
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-white">
            <span className="text-2xl">🎬</span>
          </div>
          <h1 className="text-2xl font-bold">Reels Factory</h1>
          <p className="mt-1 text-sm text-muted">مركز أتمتة المحتوى — سجّل دخولك</p>
        </div>

        <div className="card p-6">
          {!configured && (
            <div className="mb-4 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
              Supabase لسه مش متظبّط. حدّد المفاتيح في <code>app/.env.local</code> الأول.
            </div>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="label-base" htmlFor="email">
                الإيميل
              </label>
              <input
                id="email"
                type="email"
                required
                dir="ltr"
                autoComplete="email"
                className="input-base text-left"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            {mode === 'password' && (
              <div>
                <label className="label-base" htmlFor="password">
                  كلمة السر
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  dir="ltr"
                  autoComplete="current-password"
                  className="input-base text-left"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !configured}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : mode === 'magic' ? (
                <Mail className="h-4 w-4" />
              ) : (
                <LogIn className="h-4 w-4" />
              )}
              {mode === 'magic' ? 'ابعت رابط الدخول' : 'دخول'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => setMode(mode === 'password' ? 'magic' : 'password')}
            className="mt-4 w-full text-center text-sm text-brand hover:underline"
          >
            {mode === 'password' ? 'الدخول برابط على الإيميل بدلًا من كلمة السر' : 'الدخول بكلمة السر'}
          </button>

          {message && (
            <p className="mt-4 rounded-lg bg-brand-soft p-3 text-center text-sm text-fg">{message}</p>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted">
          محمي بالكامل — كل الصفحات تتطلب تسجيل الدخول.
        </p>
      </div>
    </main>
  )
}

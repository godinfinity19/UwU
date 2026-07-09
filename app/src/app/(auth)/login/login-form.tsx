'use client'

import { useState } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import { motion } from 'framer-motion'
import { Loader2, LogIn, Mail } from 'lucide-react'
import { loginAction, type LoginState } from './actions'
import { isSupabaseConfigured } from '@/lib/env'

type Mode = 'password' | 'magic'

function SubmitButton({ mode }: { mode: Mode }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:opacity-60"
    >
      {pending ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : mode === 'magic' ? (
        <Mail className="h-4 w-4" />
      ) : (
        <LogIn className="h-4 w-4" />
      )}
      {mode === 'magic' ? 'ابعت رابط الدخول' : 'دخول'}
    </button>
  )
}

export function LoginForm() {
  const [mode, setMode] = useState<Mode>('password')
  const [state, formAction] = useFormState<LoginState, FormData>(loginAction, null)
  const configured = isSupabaseConfigured()

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <motion.div
        className="w-full max-w-md"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-6 text-center">
          <motion.div
            className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-white"
            initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }}
          >
            <span className="text-2xl">🎬</span>
          </motion.div>
          <h1 className="text-2xl font-bold">Reels Factory</h1>
          <p className="mt-1 text-sm text-muted">مركز أتمتة المحتوى — سجّل دخولك</p>
        </div>

        <div className="card p-6">
          {!configured && (
            <div className="mb-4 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
              Supabase لسه مش متظبّط. حدّد المفاتيح في <code>app/.env.local</code> الأول.
            </div>
          )}

          <form action={formAction} className="space-y-4">
            <input type="hidden" name="mode" value={mode} />

            <div>
              <label className="label-base" htmlFor="email">
                الإيميل
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                dir="ltr"
                autoComplete="email"
                className="input-base text-left"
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
                  name="password"
                  type="password"
                  required
                  dir="ltr"
                  autoComplete="current-password"
                  className="input-base text-left"
                  placeholder="••••••••"
                />
              </div>
            )}

            <SubmitButton mode={mode} />
          </form>

          <button
            type="button"
            onClick={() => setMode(mode === 'password' ? 'magic' : 'password')}
            className="mt-4 w-full text-center text-sm text-brand hover:underline"
          >
            {mode === 'password' ? 'الدخول برابط على الإيميل بدلًا من كلمة السر' : 'الدخول بكلمة السر'}
          </button>

          {state && (
            <p
              className={
                state.ok
                  ? 'mt-4 rounded-lg bg-success/10 p-3 text-center text-sm text-success'
                  : 'mt-4 rounded-lg bg-danger/10 p-3 text-center text-sm text-danger'
              }
            >
              {state.message}
            </p>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted">
          محمي بالكامل — كل الصفحات تتطلب تسجيل الدخول.
        </p>
      </motion.div>
    </main>
  )
}

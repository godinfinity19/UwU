'use client'

import { useState, type ReactNode } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { motion } from 'framer-motion'
import { Clapperboard, Loader2, LogIn, Mail, UserPlus } from 'lucide-react'
import { loginAction, signupAction, type LoginState } from './actions'
import { isSupabaseConfigured } from '@/lib/env'
import { GlowBackdrop } from '@/components/decor'
import { LightPillarBackdrop } from '@/components/light-pillar/light-pillar-backdrop'
import { cn } from '@/lib/utils'

type Tab = 'login' | 'signup'
type LoginMode = 'password' | 'magic'

const PASSWORD_MIN_LENGTH = 8

function SubmitButton({ icon, label }: { icon: ReactNode; label: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:opacity-60"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {label}
    </button>
  )
}

function EmailField() {
  return (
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
  )
}

function StateMessage({ state }: { state: LoginState }) {
  if (!state) return null
  return (
    <p
      className={
        state.ok
          ? 'mt-4 rounded-lg bg-success/10 p-3 text-center text-sm text-success'
          : 'mt-4 rounded-lg bg-danger/10 p-3 text-center text-sm text-danger'
      }
    >
      {state.message}
    </p>
  )
}

function LoginTab() {
  const [mode, setMode] = useState<LoginMode>('password')
  const [state, formAction] = useFormState<LoginState, FormData>(loginAction, null)

  return (
    <>
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="mode" value={mode} />
        <EmailField />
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
        <SubmitButton
          icon={mode === 'magic' ? <Mail className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
          label={mode === 'magic' ? 'ابعت رابط الدخول' : 'دخول'}
        />
      </form>

      <button
        type="button"
        onClick={() => setMode(mode === 'password' ? 'magic' : 'password')}
        className="mt-4 w-full text-center text-sm text-brand hover:underline"
      >
        {mode === 'password' ? 'الدخول برابط على الإيميل بدلًا من كلمة السر' : 'الدخول بكلمة السر'}
      </button>

      <StateMessage state={state} />
    </>
  )
}

function SignupTab() {
  const [state, formAction] = useFormState<LoginState, FormData>(signupAction, null)
  const emailSent = state?.ok === true

  // Friendly "check your inbox" state after a confirmation email goes out.
  if (emailSent) {
    return (
      <div className="py-4 text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-success/10 text-success">
          <Mail className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-bold">راجع بريدك لتأكيد الحساب</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{state?.message}</p>
      </div>
    )
  }

  return (
    <>
      <form action={formAction} className="space-y-4">
        <EmailField />
        <div>
          <label className="label-base" htmlFor="new-password">
            كلمة السر
          </label>
          <input
            id="new-password"
            name="password"
            type="password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            dir="ltr"
            autoComplete="new-password"
            className="input-base text-left"
            placeholder="••••••••"
          />
          <p className="mt-1.5 text-xs text-muted">{PASSWORD_MIN_LENGTH} أحرف على الأقل.</p>
        </div>
        <SubmitButton icon={<UserPlus className="h-4 w-4" />} label="إنشاء الحساب" />
      </form>

      <StateMessage state={state} />
    </>
  )
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'login', label: 'تسجيل الدخول' },
  { id: 'signup', label: 'إنشاء حساب' },
]

export function LoginForm() {
  const searchParams = useSearchParams()
  const [tab, setTab] = useState<Tab>(searchParams.get('mode') === 'signup' ? 'signup' : 'login')
  const configured = isSupabaseConfigured()

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4">
      <LightPillarBackdrop enabled />
      <GlowBackdrop tone="brand" />
      <motion.div
        className="relative w-full max-w-md"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-6 text-center">
          <motion.div
            className="gradient-brand mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-glow"
            initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }}
          >
            <Clapperboard className="h-7 w-7" />
          </motion.div>
          <h1 className="text-2xl font-bold">مصنع الريلز</h1>
          <p className="mt-1 text-sm text-muted">
            {tab === 'signup' ? 'أنشئ حسابك وابدأ خلال دقائق' : 'مركز أتمتة المحتوى — سجّل دخولك'}
          </p>
        </div>

        <div className="card p-6">
          {!configured && (
            <div className="mb-4 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
              Supabase لسه مش متظبّط. حدّد المفاتيح في <code>app/.env.local</code> الأول.
            </div>
          )}

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl input-glass p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  'rounded-lg py-2 text-sm font-semibold transition-all duration-200',
                  tab === t.id ? 'bg-white/10 text-fg shadow-card' : 'text-muted hover:text-fg',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'login' ? <LoginTab /> : <SignupTab />}
        </div>

        <p className="mt-6 text-center text-xs text-muted">
          {tab === 'signup'
            ? 'بإنشائك حسابًا أنت توافق على شروط الاستخدام.'
            : 'محمي بالكامل — كل صفحات اللوحة تتطلب تسجيل الدخول.'}
        </p>
        <p className="mt-2 text-center text-xs">
          <Link href="/" className="text-muted transition-colors hover:text-brand">
            → الرجوع للصفحة الرئيسية
          </Link>
        </p>
      </motion.div>
    </main>
  )
}

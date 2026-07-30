'use client'

import { useState, type ReactNode } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { motion } from 'framer-motion'
import { Clapperboard, Loader2, LogIn, Mail, UserPlus } from 'lucide-react'
import { loginAction, signupAction, type LoginState } from './actions'
import { isSupabaseConfigured } from '@/lib/env'
// The old `GradientBackdrop` component was one div with one class. It went with
// the rest of the retired Appearance system; the class it rendered still exists
// and is now the paper canvas + dot field, so the div is inlined below.
import { cn } from '@/lib/utils'

type Tab = 'login' | 'signup'
type LoginMode = 'password' | 'magic'

const PASSWORD_MIN_LENGTH = 8

// Status blocks read as quiet notices: the flat sidenav-button tile behind a
// hairline, with the status colour carried by the text only (never a fill).
const NOTICE_CLASS = 'rounded-md border border-border/60 bg-card2/70 p-3 text-sm'

function SubmitButton({ icon, label }: { icon: ReactNode; label: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop flex w-full items-center justify-center gap-2 px-6 py-3 text-base"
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
        className="input-base"
        placeholder="you@example.com"
      />
    </div>
  )
}

function StateMessage({ state }: { state: LoginState }) {
  if (!state) return null
  return (
    <p className={cn(NOTICE_CLASS, 'mt-4 text-center', state.ok ? 'text-success' : 'text-danger')}>
      {state.message}
    </p>
  )
}

function LoginTab() {
  const [mode, setMode] = useState<LoginMode>('password')
  const [state, formAction] = useFormState<LoginState, FormData>(loginAction, null)

  return (
    <>
      <form action={formAction} className="space-y-5">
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
              className="input-base"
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
        className="mt-5 w-full text-center text-base text-brand-dark transition-colors hover:underline"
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
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-success/40 bg-card2/70 text-success">
          <Mail className="h-6 w-6" />
        </span>
        <h2 className="font-display text-lg font-semibold text-fg">راجع بريدك لتأكيد الحساب</h2>
        <p className="mt-3 text-base leading-relaxed text-muted">{state?.message}</p>
      </div>
    )
  }

  return (
    <>
      <form action={formAction} className="space-y-5">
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
            className="input-base"
            placeholder="••••••••"
          />
          <p className="mt-2 text-xs text-muted">{PASSWORD_MIN_LENGTH} أحرف على الأقل.</p>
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

/**
 * Sign-in surface — «Vision UI» (ADR-035): the navy cover gradient behind a
 * single `.card` panel (diagonal gradient, backdrop blur, the radial hairline
 * that glows mid-edge). Above it sits the wordmark on the info-gradient mark;
 * inside it, two `.chip`s pick the mode, `.input-base` fields take the details,
 * and one violet `.btn-pop` submits.
 *
 * The auth itself is untouched: real Supabase server actions, no demo account,
 * no prefilled credentials, no bypass.
 */
export function LoginForm() {
  const searchParams = useSearchParams()
  const [tab, setTab] = useState<Tab>(searchParams.get('mode') === 'signup' ? 'signup' : 'login')
  const configured = isSupabaseConfigured()

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-16">
      <div aria-hidden className="ocean-bg fixed inset-0 -z-10" />
      {/* Accent bloom behind the panel — the system's depth cue, in the pair. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-20 start-1/4 h-80 w-80 rounded-full bg-brand/20 blur-[130px]"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-24 end-1/4 h-80 w-80 rounded-full bg-brand-violet/20 blur-[130px]"
      />
      <motion.div
        className="relative w-full max-w-md"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-8 text-center">
          <motion.div
            className="bg-gradient-info shadow-glow mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-xl text-white"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }}
          >
            <Clapperboard className="h-7 w-7" />
          </motion.div>
          <h1 className="font-display text-2xl font-semibold text-fg">مصنع الريلز</h1>
          <p className="mt-3 text-base text-muted">
            {tab === 'signup' ? 'أنشئ حسابك وابدأ خلال دقائق' : 'مركز أتمتة المحتوى — سجّل دخولك'}
          </p>
        </div>

        <div className="card p-6">
          {!configured && (
            <div className={cn(NOTICE_CLASS, 'mb-5 text-warning')}>
              Supabase لسه مش متظبّط. حدّد المفاتيح في <code className="ltr">app/.env.local</code>{' '}
              الأول.
            </div>
          )}

          {/* Mode picker: chips, so the selected one fills with the info
              gradient. No colour utility here — that would beat `.chip`'s own
              selected state, which lives in the components layer. */}
          <div className="mb-6 flex gap-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                data-selected={tab === t.id}
                // `data-selected` drives the visual state; `aria-pressed` is what
                // actually tells assistive tech which of the two is active.
                aria-pressed={tab === t.id}
                className="chip flex-1 py-3"
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'login' ? <LoginTab /> : <SignupTab />}
        </div>

        <p className="mt-8 text-center text-xs text-muted">
          {tab === 'signup'
            ? 'بإنشائك حسابًا أنت توافق على شروط الاستخدام.'
            : 'محمي بالكامل — كل صفحات اللوحة تتطلب تسجيل الدخول.'}
        </p>
        <p className="mt-3 text-center text-sm">
          <Link href="/" className="text-brand-dark transition-colors hover:underline">
            → الرجوع للصفحة الرئيسية
          </Link>
        </p>
      </motion.div>
    </main>
  )
}

'use client'

import { useEffect } from 'react'

import { Icon } from '@/components/ui/Icon'
import { useMascot } from '@/components/uwu/useMascot'
import { cn } from '@/lib/cn'
import { useT } from '@/lib/prefs'

import type { LoginState } from '../login/actions'

/** How long the mascot holds each pose: a mail to go and read takes longer to take in than a refusal. */
const INBOX_MS = 15000
const PROBLEM_MS = 5000

/** The mascot beside a sign-in form: it rests on the inbox once a mail is on its way, and shows trouble otherwise. */
export function useAuthMascot(state: LoginState): void {
  const { flash, setRestState } = useMascot()
  useEffect(() => {
    if (!state) return
    if (state.mascotState === 'email' || state.ok) {
      setRestState('email')
      flash('email', INBOX_MS)
    } else {
      flash('problem', PROBLEM_MS)
    }
  }, [state, flash, setRestState])
}

/** What a sign-in form's action answered, under the form. */
export function AuthAnswer({ state }: { state: LoginState }) {
  const t = useT()
  if (!state) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-start gap-2.5 rounded-in border p-3 text-body leading-relaxed',
        state.ok ? 'border-success-line bg-success-wash text-success-ink' : 'border-critical-line bg-critical-wash text-critical-ink',
      )}
    >
      <Icon name={state.ok ? 'check-circle' : 'alert'} size={17} className="mt-0.5 shrink-0" />
      <span>{t(state.key, state.params)}</span>
    </div>
  )
}

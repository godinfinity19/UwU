'use client';

import Link from 'next/link';
import { useActionState, useEffect } from 'react';

import { AuthField, authInputClass, AuthMascotBadge, AuthSubmit } from '../_components/AuthBits';
import { forgotPasswordAction, type LoginState } from '../login/actions';
import { Icon } from '@/components/ui/Icon';
import { useMascot } from '@/components/uwu/useMascot';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import { useT } from '@/lib/prefs';

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState<LoginState, FormData>(forgotPasswordAction, null);
  const { flash, setRestState } = useMascot();
  const t = useT();

  useEffect(() => {
    if (!state) return;
    if (state.mascotState === 'email' || state.ok) {
      setRestState('email');
      flash('email', 15000);
    } else {
      flash('problem', 5000);
    }
  }, [state, flash, setRestState]);

  return (
    <div>
      <AuthMascotBadge subtitleKey="auth.forgot.badge" />

      <div className="text-center">
        <p className="eyebrow">{t('auth.forgot.eyebrow')}</p>
        <h1 className="mt-1 text-page font-bold tracking-tight text-ink-900">{t('auth.forgot.title')}</h1>
        <p className="mx-auto mt-1 max-w-[38ch] text-body leading-relaxed text-ink-600">{t('auth.forgot.lede')}</p>
      </div>

      <form ref={keepTyped} data-done={state?.ok} action={formAction} className="mt-5 flex flex-col gap-3.5">
        <AuthField label={t('auth.forgot.email')}>
          <input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            required
            className={cn(authInputClass, 'ltr-num text-start')}
          />
        </AuthField>

        <div className="pt-0.5">
          <AuthSubmit label={t('auth.forgot.submit')} pending={t('auth.forgot.submitting')} />
        </div>

        {state ? (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              'flex items-start gap-2.5 rounded-in border p-3 text-body leading-relaxed',
              state.ok
                ? 'border-success-line bg-success-wash text-success-ink'
                : 'border-critical-line bg-critical-wash text-critical-ink',
            )}
          >
            <Icon
              name={state.ok ? 'check-circle' : 'alert'}
              size={17}
              className="mt-0.5 shrink-0"
            />
            <span>{t(state.key, state.params)}</span>
          </div>
        ) : null}

        <p className="text-xs leading-relaxed text-ink-600">{t('auth.forgot.note')}</p>
      </form>

      <div className="mt-5 border-t border-ink-150 pt-4 text-center text-body text-ink-600">
        {t('auth.remembered')}{' '}
        <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700">
          {t('auth.backToSignIn')}
        </Link>
      </div>
    </div>
  );
}



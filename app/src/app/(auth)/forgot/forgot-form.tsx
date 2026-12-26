'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { AuthField, authInputClass, AuthMascotBadge, AuthSubmit } from '../_components/AuthBits';
import { AuthAnswer, useAuthMascot } from '../_components/auth-answer';
import { forgotPasswordAction, type LoginState } from '../login/actions';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import { useT } from '@/lib/prefs';

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState<LoginState, FormData>(forgotPasswordAction, null);
  const t = useT();

  useAuthMascot(state);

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

        <AuthAnswer state={state} />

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



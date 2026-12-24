'use client';

import Link from 'next/link';
import { useActionState, useEffect } from 'react';
import {
  AuthDivider,
  AuthField,
  authInputClass,
  AuthMascotBadge,
  AuthSubmit,
  GoogleOAuthButton,
  PasswordField,
} from '../_components/AuthBits';
import { signupAction, type LoginState } from '../login/actions';
import { Icon } from '@/components/ui/Icon';
import { useMascot } from '@/components/uwu/useMascot';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password-rules';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import { useT } from '@/lib/prefs';

/**
 * Wires the signup markup to `signupAction` and drives the `<Uwu />` mascot state
 * (`email` when waiting for inbox confirmation, `problem` on validation/signup errors).
 * `google`: whether Supabase Auth takes Google now, as the page read it (ISSUES BUG-34).
 */
export function SignupFormShell({ mainSiteUrl, next, google = true }: { mainSiteUrl: string; next?: string; google?: boolean }) {
  const [state, formAction] = useActionState<LoginState, FormData>(signupAction, null);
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
      <AuthMascotBadge subtitleKey="auth.signup.badge" />

      <div className="text-center">
        <p className="eyebrow">{t('auth.signup.eyebrow')}</p>
        <h1 className="mt-1 text-page font-bold tracking-tight text-ink-900">{t('auth.signup.title')}</h1>
        <p className="mx-auto mt-1 max-w-[38ch] text-body leading-relaxed text-ink-600">{t('auth.signup.lede')}</p>
      </div>

      <div className="mt-5">
        {google ? (
          <>
            <GoogleOAuthButton labelKey="auth.google.signUp" next={next} />
            <AuthDivider textKey="auth.or.signUp" />
          </>
        ) : null}

        <form ref={keepTyped} data-done={state?.ok} action={formAction} className="flex flex-col gap-3.5">
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <AuthField label={t('auth.name')}>
              <input
                name="name"
                autoComplete="name"
                placeholder={t('auth.name.placeholder')}
                required
                className={authInputClass}
              />
            </AuthField>

            <AuthField label={t('auth.workEmail')}>
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
                className={cn(authInputClass, 'ltr-num text-start')}
              />
            </AuthField>
          </div>

          <PasswordField
            label={t('auth.password')}
            name="password"
            autoComplete="new-password"
            placeholder={t('auth.password.placeholder', { n: PASSWORD_MIN_LENGTH })}
          />

          <label className="flex cursor-pointer items-start gap-2.5 rounded-in border border-ink-150 bg-paper/60 px-3 py-2.5 text-xs leading-relaxed text-ink-700">
            <input
              type="checkbox"
              name="terms"
              required
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500"
            />
            <span>
              {t('auth.agree.pre')}{' '}
              <a
                href={`${mainSiteUrl}/terms`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-2 hover:text-brand-800"
              >
                {t('auth.terms')}
              </a>
              {t('auth.agree.and')}
              <a
                href={`${mainSiteUrl}/privacy`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-2 hover:text-brand-800"
              >
                {t('auth.privacy')}
              </a>
              {t('auth.agree.post')}
            </span>
          </label>

          <div className="pt-0.5">
            <AuthSubmit label={t('auth.signup.submit')} pending={t('auth.signup.submitting')} />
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
        </form>
      </div>

      <div className="mt-5 border-t border-ink-150 pt-4 text-center text-body text-ink-600">
        {t('auth.haveAccount')}{' '}
        <Link href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} className="font-semibold text-brand-600 hover:text-brand-700">
          {t('auth.signInNow')}
        </Link>
      </div>
    </div>
  );
}



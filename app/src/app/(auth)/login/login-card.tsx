'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';

import {
  AuthDivider,
  AuthField,
  authInputClass,
  AuthSubmit,
  GoogleOAuthButton,
  PasswordField,
} from '../_components/AuthBits';
import { loginAction, type LoginState } from './actions';
import { Icon } from '@/components/ui/Icon';
import { useMascot } from '@/components/uwu/useMascot';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';

type Mode = 'password' | 'magic';

/**
 * `google`: whether Supabase Auth takes Google now (the page asked); `notice`: why a sign-in came back here,
 * already turned into words the reader can act on (`lib/auth/sign-in-errors`).
 */
export function LoginCard({
  supabaseConfigured = true,
  google = true,
  notice = null,
  next,
}: {
  supabaseConfigured?: boolean;
  google?: boolean;
  notice?: MessageKey | null;
  next?: string;
}) {
  const [mode, setMode] = useState<Mode>('password');
  const [state, formAction] = useActionState<LoginState, FormData>(loginAction, null);
  const { flash, setRestState } = useMascot();
  const t = useT();
  const magic = mode === 'magic';

  useEffect(() => {
    if (!state) return;
    if (state.mascotState === 'email') {
      setRestState('email');
      flash('email', 12000);
    } else if (state.ok) {
      flash('login', 3000);
    } else {
      flash('problem', 5000);
    }
  }, [state, flash, setRestState]);

  return (
    <div>
      <div className="text-center">
        <p className="eyebrow">{t('app.tagline')}</p>
        <h1 className="mt-1 text-page font-bold tracking-tight text-ink-900">{t('auth.login.title')}</h1>
        <p className="mx-auto mt-1 max-w-[38ch] text-body leading-relaxed text-ink-600">{t('auth.login.lede')}</p>
      </div>

      {supabaseConfigured ? null : (
        <p
          role="note"
          className="mt-4 rounded-in border border-warning-line bg-warning-wash p-3 text-xs leading-relaxed text-warning-ink"
        >
          {t('auth.notConfigured')}
        </p>
      )}

      {notice ? (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-in border border-critical-line bg-critical-wash p-3 text-body leading-relaxed text-critical-ink"
        >
          <Icon name="alert" size={17} className="mt-0.5 shrink-0" />
          <span>{t(notice)}</span>
        </p>
      ) : null}

      <div className="mt-5">
        {google ? (
          <>
            <GoogleOAuthButton labelKey="auth.google.signIn" next={next} />
            <AuthDivider textKey="auth.or.signIn" />
          </>
        ) : null}

        {/* Mode Switch Tabs (Password vs Magic Link) */}
        <div
          role="tablist"
          aria-label={t('auth.method')}
          className="mb-4 grid grid-cols-2 gap-1 rounded-full border border-ink-900/[0.06] bg-ink-900/[0.05] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!magic}
            onClick={() => setMode('password')}
            className={cn(
              'rounded-full py-1.5 text-xs font-semibold transition-all duration-150',
              !magic
                ? 'bg-white text-ink-900 shadow-hair'
                : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {t('auth.method.password')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={magic}
            onClick={() => setMode('magic')}
            className={cn(
              'rounded-full py-1.5 text-xs font-semibold transition-all duration-150',
              magic
                ? 'bg-white text-ink-900 shadow-hair'
                : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {t('auth.method.magic')}
          </button>
        </div>

        <form ref={keepTyped} data-done={state?.ok} action={formAction} className="flex flex-col gap-3.5">
          <input type="hidden" name="mode" value={mode} />
          {next ? <input type="hidden" name="next" value={next} /> : null}

          <AuthField label={t('auth.email')}>
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              required
              className={cn(authInputClass, 'ltr-num text-start')}
            />
          </AuthField>

          {magic ? null : (
            <PasswordField
              label={t('auth.password')}
              name="password"
              autoComplete="current-password"
              labelEnd={
                <Link
                  href="/forgot"
                  className="text-xs font-medium text-brand-700 hover:text-brand-800 hover:underline"
                >
                  {t('auth.forgot')}
                </Link>
              }
            />
          )}

          <div className="pt-0.5">
            <AuthSubmit
              label={magic ? t('auth.magic.submit') : t('auth.login.submit')}
              pending={magic ? t('auth.magic.submitting') : t('auth.login.submitting')}
            />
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
        {t('auth.noAccount')}{' '}
        <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : '/signup'} className="font-semibold text-brand-600 hover:text-brand-700">
          {t('auth.createAccount')}
        </Link>
      </div>
    </div>
  );
}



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
import { usePrefs } from '@/lib/prefs';

type Mode = 'password' | 'magic';

export function LoginCard({ supabaseConfigured = true, next }: { supabaseConfigured?: boolean; next?: string }) {
  const [mode, setMode] = useState<Mode>('password');
  const [state, formAction] = useActionState<LoginState, FormData>(loginAction, null);
  const mascot = useMascot('welcome');
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const magic = mode === 'magic';

  useEffect(() => {
    if (!state) return;
    if (state.mascotState === 'email') {
      mascot.setRestState('email');
      mascot.flash('email', 12000);
    } else if (state.ok) {
      mascot.flash('login', 3000);
    } else {
      mascot.flash('problem', 5000);
    }
  }, [state, mascot]);

  return (
    <div>
      <div className="text-center">
        <p className="eyebrow">{isAr ? 'سمسار الأتمتة' : 'The automation broker'}</p>
        <h1 className="mt-1 text-page font-bold tracking-tight text-ink-900">
          {isAr ? 'سجّل دخولك إلى لوحة التحكم' : 'Sign in to your dashboard'}
        </h1>
        <p className="mx-auto mt-1 max-w-[38ch] text-body leading-relaxed text-ink-600">
          {isAr
            ? 'محرّكاتك ومسارات عملك وتشغيلاتك — في مكان واحد.'
            : 'Your engines, workflows and runs — in one place.'}
        </p>
      </div>

      {supabaseConfigured ? null : (
        <p
          role="note"
          className="mt-4 rounded-in border border-warning-line bg-warning-wash p-3 text-xs leading-relaxed text-warning-ink"
        >
          {isAr ? (
            <>
              الاتصال بـ Supabase غير مضبوط على هذا الخادم، فلا يمكن تسجيل الدخول. تحتاج{' '}
              <code className="ltr-num">NEXT_PUBLIC_SUPABASE_URL</code> و{' '}
              <code className="ltr-num">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> وقت البناء.
            </>
          ) : (
            <>
              Supabase connection is not configured on this server. Build-time{' '}
              <code className="ltr-num">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
              <code className="ltr-num">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> are required.
            </>
          )}
        </p>
      )}

      <div className="mt-5">
        {/* Primary OAuth — Google Sign-In */}
        <GoogleOAuthButton
          label="تسجيل الدخول باستخدام Google"
          labelEn="Sign in with Google"
          next={next}
        />

        <AuthDivider text="أو باستخدام البريد الإلكتروني" textEn="or sign in with email" />

        {/* Mode Switch Tabs (Password vs Magic Link) */}
        <div
          role="tablist"
          aria-label={isAr ? 'طريقة تسجيل الدخول' : 'Sign-in method'}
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
            {isAr ? 'كلمة السر' : 'Password'}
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
            {isAr ? 'رابط فوري على البريد' : 'Instant Magic Link'}
          </button>
        </div>

        <form action={formAction} className="flex flex-col gap-3.5">
          <input type="hidden" name="mode" value={mode} />
          {next ? <input type="hidden" name="next" value={next} /> : null}

          <AuthField label={isAr ? 'البريد الإلكتروني' : 'Email Address'}>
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
              label={isAr ? 'كلمة السر' : 'Password'}
              name="password"
              autoComplete="current-password"
              labelEnd={
                <Link
                  href="/forgot"
                  className="text-xs font-medium text-brand-600 hover:text-brand-700 hover:underline"
                >
                  {isAr ? 'نسيت كلمة السر؟' : 'Forgot password?'}
                </Link>
              }
            />
          )}

          <div className="pt-0.5">
            <AuthSubmit
              label={
                magic
                  ? isAr
                    ? 'أرسل رابط الدخول الفوري'
                    : 'Send Instant Magic Link'
                  : isAr
                    ? 'تسجيل الدخول'
                    : 'Sign In'
              }
              pending={
                magic
                  ? isAr
                    ? 'جارٍ إرسال الرابط…'
                    : 'Sending magic link…'
                  : isAr
                    ? 'جارٍ تسجيل الدخول…'
                    : 'Signing in…'
              }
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
              <span>{state.message}</span>
            </div>
          ) : null}
        </form>
      </div>

      <div className="mt-5 border-t border-ink-150 pt-4 text-center text-body text-ink-600">
        {isAr ? 'ليس لديك حساب؟' : "Don't have an account?"}{' '}
        <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : '/signup'} className="font-semibold text-brand-600 hover:text-brand-700">
          {isAr ? 'أنشئ حسابًا جديدًا' : 'Create a new account'}
        </Link>
      </div>
    </div>
  );
}



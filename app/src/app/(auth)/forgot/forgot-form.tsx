'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useFormState } from 'react-dom';

import { AuthField, authInputClass, AuthMascotBadge, AuthSubmit } from '../_components/AuthBits';
import { forgotPasswordAction, type LoginState } from '../login/actions';
import { Icon } from '@/components/ui/Icon';
import { useMascot } from '@/components/uwu/useMascot';
import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';

export function ForgotPasswordForm() {
  const [state, formAction] = useFormState<LoginState, FormData>(forgotPasswordAction, null);
  const mascot = useMascot('welcome');
  const { locale } = usePrefs();
  const isAr = locale === 'ar';

  useEffect(() => {
    if (!state) return;
    if (state.mascotState === 'email' || state.ok) {
      mascot.setRestState('email');
      mascot.flash('email', 15000);
    } else {
      mascot.flash('problem', 5000);
    }
  }, [state, mascot]);

  return (
    <div>
      <AuthMascotBadge
        subtitle={
          isAr
            ? 'أدخل بريدك الإلكتروني لإرسال رابط استعادة الحساب'
            : 'Enter your email to receive a password reset link'
        }
        subtitleEn="Enter your email to receive a password reset link"
      />

      <div className="text-center">
        <p className="eyebrow">{isAr ? 'استعادة الوصول' : 'Account Recovery'}</p>
        <h1 className="mt-1 text-page font-bold tracking-tight text-ink-900">
          {isAr ? 'استعادة كلمة السر' : 'Reset your password'}
        </h1>
        <p className="mx-auto mt-1 max-w-[38ch] text-body leading-relaxed text-ink-600">
          {isAr
            ? 'اكتب بريدك الإلكتروني وسنرسل إليك رابطًا آمنًا لإعادة تعيين كلمة السر.'
            : "Enter your registered email address and we'll send you a secure link to reset your password."}
        </p>
      </div>

      <form action={formAction} className="mt-5 flex flex-col gap-3.5">
        <AuthField label={isAr ? 'البريد الإلكتروني المسجّل' : 'Registered Email Address'}>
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
          <AuthSubmit
            label={isAr ? 'أرسل رابط استعادة كلمة السر' : 'Send Password Reset Link'}
            pending={isAr ? 'جارٍ إرسال الرابط…' : 'Sending reset link…'}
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

        <p className="text-xs leading-relaxed text-ink-500">
          {isAr
            ? 'إن كان هناك حساب على هذا البريد، سيصلك رابط آمن خلال دقيقة. يمكنك أيضًا الدخول مباشرة عبر Google أو عبر «رابط فوري على البريد» من صفحة تسجيل الدخول.'
            : 'If an account exists for this email, you will receive a secure reset link within a minute. You can also sign in directly via Google or Instant Magic Link.'}
        </p>
      </form>

      <div className="mt-5 border-t border-ink-150 pt-4 text-center text-body text-ink-600">
        {isAr ? 'تذكّرت كلمة السر؟' : 'Remembered your password?'}{' '}
        <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700">
          {isAr ? 'عُد إلى تسجيل الدخول' : 'Back to Sign In'}
        </Link>
      </div>
    </div>
  );
}



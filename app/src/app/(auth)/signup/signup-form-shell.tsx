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
import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';

/**
 * Wires the signup markup to `signupAction` and drives the `<Uwu />` mascot state
 * (`email` when waiting for inbox confirmation, `problem` on validation/signup errors).
 */
export function SignupFormShell({ mainSiteUrl, next }: { mainSiteUrl: string; next?: string }) {
  const [state, formAction] = useActionState<LoginState, FormData>(signupAction, null);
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
            ? 'أهلًا بك في UwUMat9 — أنشئ مساحة عملك الآن'
            : 'Welcome to UwUMat9 — launch your workspace now'
        }
        subtitleEn="Welcome to UwUMat9 — launch your workspace now"
      />

      <div className="text-center">
        <p className="eyebrow">{isAr ? 'ابدأ مجانًا' : 'Start Free'}</p>
        <h1 className="mt-1 text-page font-bold tracking-tight text-ink-900">
          {isAr ? 'أنشئ حسابًا جديدًا' : 'Create your account'}
        </h1>
        <p className="mx-auto mt-1 max-w-[38ch] text-body leading-relaxed text-ink-600">
          {isAr
            ? 'اربط محرّكك، ثبّت مسار عمل، وراقبه يعمل — مجانًا خلال فترة الإطلاق.'
            : 'Connect your engine, install a workflow, watch it run — free during launch.'}
        </p>
      </div>

      <div className="mt-5">
        <GoogleOAuthButton
          label={isAr ? 'التسجيل السريع باستخدام Google' : 'Sign up with Google'}
          labelEn="Sign up with Google"
          next={next}
        />

        <AuthDivider
          text={isAr ? 'أو أنشئ حسابًا بالبريد الإلكتروني' : 'or create an account with email'}
          textEn="or create an account with email"
        />

        <form action={formAction} className="flex flex-col gap-3.5">
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <AuthField label={isAr ? 'الاسم أو المؤسسة' : 'Full or Workspace Name'}>
              <input
                name="name"
                autoComplete="name"
                placeholder={isAr ? 'مساحة عمل زاك' : 'Zac Workspace'}
                required
                className={authInputClass}
              />
            </AuthField>

            <AuthField label={isAr ? 'البريد الإلكتروني' : 'Work Email'}>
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
            label={isAr ? 'كلمة السر' : 'Password'}
            name="password"
            autoComplete="new-password"
            placeholder={isAr ? '8 أحرف على الأقل' : 'At least 8 characters'}
          />

          <label className="flex cursor-pointer items-start gap-2.5 rounded-in border border-ink-150 bg-paper/60 px-3 py-2.5 text-xs leading-relaxed text-ink-700">
            <input
              type="checkbox"
              name="terms"
              required
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500"
            />
            <span>
              {isAr ? (
                <>
                  أوافق على{' '}
                  <a
                    href={`${mainSiteUrl}/terms`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-brand-600 underline decoration-brand-200 underline-offset-2 hover:text-brand-700"
                  >
                    شروط الخدمة
                  </a>{' '}
                  و
                  <a
                    href={`${mainSiteUrl}/privacy`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-brand-600 underline decoration-brand-200 underline-offset-2 hover:text-brand-700"
                  >
                    سياسة الخصوصية
                  </a>{' '}
                  الخاصة بمنصة UwUMat9.
                </>
              ) : (
                <>
                  I agree to the UwUMat9{' '}
                  <a
                    href={`${mainSiteUrl}/terms`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-brand-600 underline decoration-brand-200 underline-offset-2 hover:text-brand-700"
                  >
                    Terms of Service
                  </a>{' '}
                  and{' '}
                  <a
                    href={`${mainSiteUrl}/privacy`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-brand-600 underline decoration-brand-200 underline-offset-2 hover:text-brand-700"
                  >
                    Privacy Policy
                  </a>
                  .
                </>
              )}
            </span>
          </label>

          <div className="pt-0.5">
            <AuthSubmit
              label={isAr ? 'إنشاء الحساب وبدء الاستخدام' : 'Create Account & Get Started'}
              pending={isAr ? 'جارٍ إنشاء الحساب…' : 'Creating account…'}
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
        {isAr ? 'لديك حساب بالفعل؟' : 'Already have an account?'}{' '}
        <Link href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} className="font-semibold text-brand-600 hover:text-brand-700">
          {isAr ? 'سجّل دخولك الآن' : 'Sign in now'}
        </Link>
      </div>
    </div>
  );
}



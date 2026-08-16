'use client';

import { useState } from 'react';
import { useFormState } from 'react-dom';

import { AuthSubmit, PasswordField } from '../_components/AuthBits';
import { loginAction, type LoginState } from './actions';
import { Field, inputClass } from '@/components/ui/Modal';
import { cn } from '@/lib/cn';

/**
 * The sign-in form.
 *
 * ## Why this replaced `login-form.tsx`
 *
 * The old one was the last screen still written in «Vision UI» (ADR-035) — dark
 * navy cover, gradient card, violet accent — three design systems ago. It rendered
 * a full-screen `<main className="min-h-screen">` **inside** `(auth)/layout.tsx`,
 * which is itself a two-panel screen, so the product's own auth frame was being
 * covered by a page that predated it.
 *
 * It also could not be seen. `login/page.tsx` wrapped it in `<Suspense>` because it
 * called `useSearchParams()`; on the live server the boundary never resolved —
 * the served HTML carried the finished form parked in `<div hidden id="S:1">`, one
 * `<!--$?-->` pending marker, and **zero** `$RC(…)` swap calls, so nothing ever
 * moved it into the document. Visitors got the fallback: a blank paper gradient.
 * `/signup`, which renders straight through with no boundary at all, was fine —
 * that contrast is what identified the cause.
 *
 * So this uses the same parts as `/signup` (`Field`, `inputClass`,
 * `PasswordField`, `AuthSubmit`) and needs no Suspense, because it reads no search
 * params. The mode toggle is local state, which is what it always should have been.
 *
 * The auth itself is untouched: the same `loginAction`, the same rate limit, no
 * demo account, no prefilled credentials, no bypass.
 */

type Mode = 'password' | 'magic';

export function LoginCard() {
  const [mode, setMode] = useState<Mode>('password');
  const [state, formAction] = useFormState<LoginState, FormData>(loginAction, null);
  const magic = mode === 'magic';

  return (
    <>
      <form action={formAction} className="mt-8 flex flex-col gap-5">
        {/* The action reads this to choose password vs. one-time link. */}
        <input type="hidden" name="mode" value={mode} />

        <Field label="الإيميل">
          <input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@studio.com"
            required
            className={inputClass}
          />
        </Field>

        {/* Unmounted rather than hidden in magic mode: `PasswordField` renders a
            `required` input, and a required field the person cannot see is a form
            that refuses to submit without ever saying why. */}
        {magic ? null : (
          <PasswordField label="كلمة السر" name="password" autoComplete="current-password" />
        )}

        <AuthSubmit
          label={magic ? 'أرسل رابط الدخول' : 'دخول'}
          pending={magic ? 'جارٍ الإرسال…' : 'جارٍ الدخول…'}
        />

        {state ? (
          <p
            role="status"
            aria-live="polite"
            className={cn(
              'text-body leading-relaxed',
              state.ok ? 'text-success-ink' : 'text-critical-ink',
            )}
          >
            {state.message}
          </p>
        ) : null}
      </form>

      <button
        type="button"
        onClick={() => setMode(magic ? 'password' : 'magic')}
        className="mt-5 text-body font-medium text-brand-600 transition-colors duration-150 ease-brand hover:text-brand-700"
      >
        {magic ? 'الدخول بكلمة السر' : 'الدخول برابط على البريد بدلًا من كلمة السر'}
      </button>
    </>
  );
}

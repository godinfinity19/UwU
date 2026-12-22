'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import type { ActionState } from '@/lib/action-result';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/lib/auth/password-rules';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import { useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { Card } from '@/components/ui/Card';
import { inputClass } from '@/components/ui/Modal';

import { setPassword } from './actions';

/**
 * Two fields and a button. The account's e-mail rides along as a read-only
 * `username` so a password manager files the new password under the right
 * account instead of guessing.
 */
export function PasswordForm({ email }: { email: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<ActionState, FormData>(setPassword, null);

  return (
    <RevealBlock>
      <Card>
        <form ref={keepTyped} data-done={state?.ok} action={action} className="flex flex-col gap-4">
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="eyebrow">{t('pw.new')}</span>
              <input
                name="password"
                type="password"
                required
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                autoComplete="new-password"
                dir="ltr"
                className={cn(inputClass, 'text-start')}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="eyebrow">{t('pw.confirm')}</span>
              <input
                name="confirm"
                type="password"
                required
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                autoComplete="new-password"
                dir="ltr"
                className={cn(inputClass, 'text-start')}
              />
            </label>
          </div>
          <p className="text-xs leading-relaxed text-ink-600">{t('pw.hint', { n: PASSWORD_MIN_LENGTH })}</p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="h-[38px] brand-fill rounded-full px-5 text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97] disabled:opacity-60"
            >
              {pending ? t('action.saving') : t('pw.submit')}
            </button>
            {state ? (
              <p role="status" className={state.ok ? 'text-body text-success-ink' : 'text-body text-critical-ink'}>
                {t(state.key, state.params)}
              </p>
            ) : null}
          </div>

          <Link
            href="/account"
            className="self-start text-body font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-[3px] hover:text-brand-800"
          >
            {t('pw.back')}
          </Link>
        </form>
      </Card>
    </RevealBlock>
  );
}

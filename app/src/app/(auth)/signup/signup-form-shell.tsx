'use client';

import type { ReactNode } from 'react';
import { useFormState } from 'react-dom';
import { signupAction, type LoginState } from '../login/actions';

/**
 * Wires the transplanted signup markup to the EXISTING `signupAction`.
 *
 * The incoming page shipped as a static form with no action — the design without
 * the plumbing. Rather than write a second signup path, this shell owns the
 * binding and the fields stay exactly as designed: it takes them as children.
 *
 * `useFormState`, not `useActionState` — this project is on React 18.3.1, and the
 * rest of the auth code (login-form.tsx) uses the same hook.
 *
 * A server component cannot hold the hook and the page needs `export const
 * metadata`, so the split is a shell rather than a `'use client'` on the page.
 */
export function SignupFormShell({ children, className }: { children: ReactNode; className?: string }) {
  const [state, formAction] = useFormState<LoginState, FormData>(signupAction, null);

  return (
    <form action={formAction} className={className}>
      {children}
      {state ? (
        <p
          role="status"
          aria-live="polite"
          className={`text-body leading-relaxed ${state.ok ? 'text-success-ink' : 'text-critical-ink'}`}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';

import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Field, inputClass } from '@/components/ui/Modal';

/**
 * The two pieces of an auth form that need state. Everything else — the label
 * wrapper, the input style, the button — is the product's own component, so these
 * screens cannot drift from the dialogs inside the app.
 */

/** a password field with a real reveal toggle */
export function PasswordField({
  label,
  name,
  autoComplete,
  hint,
  placeholder = '••••••••',
}: {
  label: string;
  name: string;
  autoComplete: string;
  hint?: string;
  placeholder?: string;
}) {
  const [shown, setShown] = useState(false);

  return (
    <Field label={label} hint={hint}>
      <span className="relative block">
        <input
          name={name}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required
          className={cn(inputClass, 'pe-10')}
        />
        {/* a real button with a name, not an icon that changes shape silently */}
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-pressed={shown}
          aria-label={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
          className="absolute end-1 top-1/2 grid h-[30px] w-[30px] -translate-y-1/2 place-items-center rounded-sm text-ink-500 transition-colors duration-150 ease-brand hover:text-ink-900"
        >
          <Icon name="eye" size={15} />
        </button>
      </span>
    </Field>
  );
}

/**
 * The submit button, with a pending state that is honest.
 *
 * ## 🔴 What this used to be
 *
 * It was written while these screens were still a design with no plumbing, so it
 * *demonstrated* the busy state: `onClick` called `e.preventDefault()`, flipped a
 * local flag, and cleared it on a 1400ms timer. That was the right call for a
 * button with nothing behind it.
 *
 * Then `/signup` grew a real Server Action — and kept this button. A click ran the
 * fake spinner and **cancelled the submit**, so the form posted nothing, the action
 * never ran, no account was ever created and no message could appear, because
 * there was no result to render. The screen looked like it was working, which is
 * the worst way for it to fail.
 *
 * `useFormStatus` is the honest source: it reports the pending state of the form
 * this button actually belongs to, and it requires no `onClick` at all — so the
 * browser's native submit is never intercepted. It only works from a component
 * rendered INSIDE the `<form>`, which is why this stays its own component rather
 * than folding into the page.
 */
export function AuthSubmit({ label, pending }: { label: string; pending: string }) {
  const { pending: busy } = useFormStatus();

  return (
    <Button
      type="submit"
      variant="solid"
      className="w-full"
      aria-busy={busy}
      disabled={busy}
      icon={busy ? 'spinner' : undefined}
    >
      {busy ? pending : label}
    </Button>
  );
}

'use client';

import { useState } from 'react';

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
 * There is no endpoint behind this yet, so the click *demonstrates* the state
 * rather than navigating somewhere that would imply an account now exists. When a
 * real call is wired in, the only change is what resolves the promise.
 */
export function AuthSubmit({ label, pending }: { label: string; pending: string }) {
  const [busy, setBusy] = useState(false);

  return (
    <Button
      type="submit"
      variant="solid"
      className="w-full"
      aria-busy={busy}
      disabled={busy}
      icon={busy ? 'spinner' : undefined}
      onClick={(e) => {
        e.preventDefault();
        setBusy(true);
        window.setTimeout(() => setBusy(false), 1400);
      }}
    >
      {busy ? pending : label}
    </Button>
  );
}

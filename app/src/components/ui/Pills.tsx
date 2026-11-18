'use client';

import { useId, type ReactNode } from 'react';

import { cn } from '@/lib/cn';

/**
 * One choice among a few, as capsules: the setup window's steps and the publish window's (ADR-114, ADR-117). Native
 * radios: the arrow keys, the focus and the group's name come from the platform. The line under them says what the
 * chosen one does.
 */
export function Pills<V extends string | number>({
  legend,
  value,
  options,
  onChange,
  hint,
}: {
  legend: string;
  value: V;
  options: readonly { readonly value: V; readonly label: ReactNode }[];
  onChange: (next: V) => void;
  hint?: string;
}) {
  const name = useId();
  const hintId = useId();
  return (
    <fieldset aria-describedby={hint ? hintId : undefined} className="min-w-0">
      <legend className="eyebrow mb-2">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              // `relative`: the hidden radio is placed by its label, inside whatever scrolls, so focusing it never
              // scrolls a box that only clips (a tall dialog's sheet went blank that way)
              'relative inline-flex h-[32px] min-w-[40px] cursor-pointer items-center justify-center rounded-full border px-3 text-sm font-medium transition-colors duration-150 ease-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40',
              value === option.value ? 'border-brand-500 bg-white text-ink-900' : 'border-ink-200 bg-white/70 text-ink-600 hover:text-ink-900',
            )}
          >
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
      {hint ? (
        <p id={hintId} className="mt-2 text-xs text-ink-600">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}

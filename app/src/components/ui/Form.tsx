'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useMemo, useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * The form-page layout.
 *
 * Two decisions carry it:
 *
 *  1. **Sections are titled and explained, not just grouped.** These forms feed
 *     a language model, so a field's effect is invisible — the owner cannot tell
 *     from the input box that "tone" changes every caption. The explanation is
 *     part of the control, not documentation elsewhere.
 *
 *  2. **The save bar appears only when something changed, and it names the
 *     count.** A permanently visible Save is furniture; one that arrives when
 *     there is work to do is a signal. It also removes the question every
 *     settings page provokes — "did that save?" — because the bar leaving *is*
 *     the confirmation.
 */

export function FormPage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex max-w-prose flex-col gap-6 pb-28', className)}>{children}</div>;
}

export function FormSection({
  title,
  hint,
  aside,
  children,
}: {
  title: string;
  hint?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-card border border-ink-150 bg-white">
      <header className="flex flex-wrap items-start gap-3 border-b border-ink-150 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-card font-semibold">{title}</h2>
          {hint ? <p className="mt-1 text-xs leading-relaxed text-ink-500">{hint}</p> : null}
        </div>
        {aside ? <div className="shrink-0">{aside}</div> : null}
      </header>
      <div className="flex flex-col gap-5 p-5">{children}</div>
    </section>
  );
}

/** one labelled control, with its explanation and its error in fixed places */
export function FormRow({
  label,
  hint,
  error,
  htmlFor,
  children,
  aside,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  htmlFor?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-body font-medium text-ink-900">
          {label}
        </label>
        {aside}
      </div>
      {hint ? <p className="-mt-1 text-xs leading-relaxed text-ink-500">{hint}</p> : null}
      {children}
      {error ? (
        <p role="alert" className="flex items-center gap-[6px] text-xs text-critical-ink">
          <Icon name="alert" size={12} />
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const fieldClass =
  'h-[38px] w-full rounded-in border border-ink-200 bg-white px-3 text-body text-ink-900 placeholder:text-ink-400 transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20';

export const areaClass =
  'min-h-[96px] w-full resize-y rounded-in border border-ink-200 bg-white px-3 py-2 text-body leading-relaxed text-ink-900 placeholder:text-ink-400 transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20';

/** a switch that reads as on/off without relying on colour alone */
export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full border transition-colors duration-240 ease-brand disabled:opacity-45',
        checked ? 'border-ink-900 bg-ink-900' : 'border-ink-200 bg-ink-100',
      )}
    >
      <motion.span
        layout
        transition={T.med}
        className={cn(
          'grid h-[18px] w-[18px] place-items-center rounded-full bg-white shadow-hair',
          // logical inset so the knob travels the reading direction, not "right"
          checked ? 'ms-auto me-[2px]' : 'ms-[2px]',
        )}
      >
        <Icon
          name={checked ? 'check' : 'close'}
          size={10}
          strokeWidth={2.4}
          className={checked ? 'text-ink-900' : 'text-ink-400'}
        />
      </motion.span>
    </button>
  );
}

/** multi-select as a row of chips — used for platforms and languages */
export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: T; label: string; disabled?: boolean; disabledReason?: string }[];
  value: T[];
  onChange: (next: T[]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.key);
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            title={o.disabledReason}
            onClick={() => onChange(on ? value.filter((v) => v !== o.key) : [...value, o.key])}
            className={cn(
              'inline-flex items-center gap-2 rounded-full border px-3 py-[6px] text-xs font-medium transition-[background-color,border-color,color] duration-150 ease-brand disabled:cursor-not-allowed disabled:opacity-45',
              on ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300',
            )}
          >
            <Icon name={on ? 'check' : 'plus'} size={11} strokeWidth={2} />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ── the save bar ────────────────────────────────────────────────────────── */

/**
 * Tracks a draft against its baseline and reports exactly which fields moved.
 * Naming the changed fields — rather than a bare "unsaved changes" — is what
 * lets someone leave a long form half-finished and come back without re-reading
 * all of it.
 */
export function useDraft<T extends Record<string, unknown>>(initial: T) {
  const [draft, setDraft] = useState<T>(initial);

  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  const changed = useMemo(
    () => (Object.keys(initial) as (keyof T)[]).filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(initial[k])),
    [draft, initial],
  );

  const reset = useCallback(() => setDraft(initial), [initial]);

  return { draft, set, setDraft, changed, dirty: changed.length > 0, reset };
}

export function SaveBar({
  dirty,
  count,
  onSave,
  onReset,
  saving = false,
}: {
  dirty: boolean;
  count: number;
  onSave: () => void;
  onReset: () => void;
  saving?: boolean;
}) {
  return (
    <AnimatePresence>
      {dirty ? (
        <motion.div
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 16, opacity: 0 }}
          transition={T.swap}
          className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-4 no-print"
        >
          <div
            role="status"
            className="surface-glass flex w-full max-w-prose items-center gap-3 rounded-full border border-ink-900/10 bg-ink-900/95 px-4 py-[10px] text-white shadow-pop on-ink"
          >
            <Icon name="info" size={15} className="shrink-0 text-white/70" />
            <p className="min-w-0 flex-1 truncate text-xs">
              {count} {count === 1 ? 'حقل اتغيّر' : count === 2 ? 'حقلين اتغيّروا' : 'حقول اتغيّرت'} ولسه مش متحفوظين
            </p>
            <Button size="sm" variant="onInk" onClick={onReset}>
              رجّع
            </Button>
            <Button size="sm" variant="onInkSolid" icon="save" onClick={onSave} disabled={saving}>
              {saving ? 'بيحفظ…' : 'احفظ'}
            </Button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

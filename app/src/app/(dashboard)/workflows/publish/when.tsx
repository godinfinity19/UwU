'use client';

import { useId } from 'react';

import { inOwnClock } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { SCHEDULE_WINDOW } from '@/lib/publishing/options/limits';
import { inputClass } from '@/components/ui/Modal';
import { Pills } from '@/components/ui/Pills';

import { fromLocalInput, toLocalInput, whenOf, type WhenDraft } from './draft';

/**
 * ── When a clip goes out (ADR-117) ───────────────────────────────────────────
 *
 * Now, or at a time in the person's own clock from ten minutes to twenty-nine days ahead, Facebook's own window,
 * kept for Instagram too. The time chosen is read back in words with its clock named, so "18:30" is never
 * ambiguous, and a time outside the window says why before anything is sent.
 */

/** A schedule starts an hour ahead, on the next five minutes. */
function firstTime(nowMs: number): string {
  const step = 5 * 60_000;
  return toLocalInput(Math.ceil((nowMs + 3600_000) / step) * step);
}

export function WhenSection({ value, onChange, nowMs }: { value: WhenDraft; onChange: (next: WhenDraft) => void; nowMs: number }) {
  const t = useT();
  const { locale } = usePrefs();
  const id = useId();
  const statusId = useId();
  const hintId = useId();
  const checked = whenOf(value, nowMs);
  const problem = typeof checked === 'string' ? checked : null;
  const at = value.mode === 'schedule' ? fromLocalInput(value.local) : Number.NaN;

  return (
    <section className="flex flex-col gap-3">
      <Pills
        legend={t('pub.when.title')}
        value={value.mode}
        options={[
          { value: 'now', label: t('pub.when.now') },
          { value: 'schedule', label: t('pub.when.later') },
        ]}
        onChange={(mode) => onChange(mode === 'now' ? { mode } : { mode, local: value.mode === 'schedule' ? value.local : firstTime(nowMs) })}
      />
      {value.mode === 'schedule' ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className="eyebrow">
            {t('pub.when.at')}
          </label>
          <input
            id={id}
            type="datetime-local"
            value={value.local}
            min={toLocalInput(nowMs + SCHEDULE_WINDOW.minAheadMs)}
            max={toLocalInput(nowMs + SCHEDULE_WINDOW.maxAheadMs)}
            onChange={(event) => onChange({ mode: 'schedule', local: event.target.value })}
            aria-invalid={problem !== null || undefined}
            aria-describedby={`${statusId} ${hintId}`}
            className={`${inputClass} max-w-[320px]`}
          />
          <p id={statusId} role="status" className={problem ? 'text-xs font-medium text-critical-ink' : 'text-xs font-medium text-ink-800'}>
            {problem ? t(problem) : Number.isFinite(at) ? t('pub.when.goes', { time: inOwnClock(new Date(at).toISOString(), locale) }) : ''}
          </p>
          <p id={hintId} className="text-xs text-ink-600">
            {t('pub.when.hint')}
          </p>
        </div>
      ) : null}
    </section>
  );
}

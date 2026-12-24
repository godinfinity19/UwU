'use client';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';

import { SelectField } from './fields';
import { STORY_GAP } from '@/lib/templates/content-repost/stories';

import { DEFAULT_GAP, gapMinutesOf, type GapDraft } from './story-model';

/**
 * ── The gap between two stories (ADR-141 #5, as ADR-139 #1 draws it) ─────────
 *
 * Typed as hours and minutes, an hour unless changed; or, by the button beside its name, picked from a list of one to
 * thirty-one days. A gap that cannot be read, or one under fifteen minutes, says why under the fields as it is typed.
 */

const DAYS = Array.from({ length: STORY_GAP.daysMax }, (_, index) => index + 1);

/** One of the two typed fields: its name above it, a short box of digits (the field fills the box's width). */
function Part({ label, value, onChange, describedBy }: { label: string; value: string; onChange: (next: string) => void; describedBy: string }) {
  const id = useSteadyId();
  return (
    <div className="flex w-20 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-ink-700">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={describedBy}
        className={cn(inputClass, 'text-center tabular-nums')}
      />
    </div>
  );
}

export function GapField({ value, onChange }: { value: GapDraft; onChange: (next: GapDraft) => void }) {
  const t = useT();
  const titleId = useSteadyId();
  const statusId = useSteadyId();
  const hintId = useSteadyId();
  const minutes = gapMinutesOf(value);
  const problem = minutes === null ? t('pub.story.gapInvalid') : minutes < STORY_GAP.minMinutes ? t('pub.story.gapShort', { n: STORY_GAP.minMinutes }) : null;
  const describedBy = `${statusId} ${hintId}`;

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={titleId} className="eyebrow">
          {t('pub.story.gap')}
        </h3>
        <button
          type="button"
          onClick={() => onChange(value.mode === 'time' ? { mode: 'days', days: 1 } : DEFAULT_GAP)}
          className="text-xs font-semibold text-brand-700 underline-offset-2 hover:underline"
        >
          {t(value.mode === 'time' ? 'pub.story.gap.inDays' : 'pub.story.gap.inTime')}
        </button>
      </div>
      <div className="sheet-tile flex flex-col gap-2 p-3">
        {value.mode === 'time' ? (
          <div role="group" aria-labelledby={titleId} className="flex items-end gap-3">
            <Part label={t('pub.story.gap.hours')} value={value.hours} onChange={(hours) => onChange({ ...value, hours })} describedBy={describedBy} />
            <Part label={t('pub.story.gap.minutes')} value={value.minutes} onChange={(minutes) => onChange({ ...value, minutes })} describedBy={describedBy} />
          </div>
        ) : (
          <SelectField
            label={t('pub.story.gap.days')}
            value={String(value.days)}
            onChange={(days) => onChange({ mode: 'days', days: Number(days) })}
            options={DAYS.map((days) => ({ value: String(days), label: t('pub.story.gap.day', { n: days }) }))}
          />
        )}
        {/* always on the page, so what appears in it is heard */}
        <p id={statusId} role="status" className="flex items-center gap-1.5 text-xs font-medium text-critical-ink">
          {problem ? (
            <>
              <Icon name="alert" size={12} className="shrink-0" />
              {problem}
            </>
          ) : null}
        </p>
        <p id={hintId} className="text-xs leading-relaxed text-ink-600">
          {t('pub.story.gap.hint')}
        </p>
      </div>
    </section>
  );
}

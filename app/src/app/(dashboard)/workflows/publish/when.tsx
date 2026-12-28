'use client';

import { useOwnClock } from '@/lib/own-clock';
import { usePrefs, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';

import { ChoiceCards } from './choice-cards';
import { fromLocalInput, toLocalInput, whenOf, type WhenDraft } from '@/lib/publishing/draft';
import { ScheduleWheel } from './schedule-wheel';

/**
 * ── When a clip goes out (ADR-117) ───────────────────────────────────────────
 *
 * Now, or at a time in the person's own clock from ten minutes to twenty-nine days ahead, Facebook's own window,
 * kept for Instagram too. The two ways are cards, each saying what it does (ADR-122). The time is picked on four
 * wheels (ADR-124), read back in words with its clock named, so "18:30" is never ambiguous, and a time outside the
 * window says why before anything is sent.
 */

/** A schedule starts an hour ahead, on the next five minutes. */
function firstTime(nowMs: number): string {
  const step = 5 * 60_000;
  return toLocalInput(Math.ceil((nowMs + 3600_000) / step) * step);
}

/** A window's own words for the two ways and the window: a clip's unless told, a timeline of stories its own (StoryX). */
export type WhenWords = { readonly legend?: string; readonly nowHint?: string; readonly laterHint?: string; readonly hint?: string };

export function WhenSection({ value, onChange, nowMs, words = {} }: { value: WhenDraft; onChange: (next: WhenDraft) => void; nowMs: number; words?: WhenWords }) {
  const t = useT();
  const ownClock = useOwnClock(usePrefs().locale);
  const id = useSteadyId();
  const statusId = useSteadyId();
  const hintId = useSteadyId();
  const checked = whenOf(value, nowMs);
  const problem = typeof checked === 'string' ? checked : null;
  const at = value.mode === 'schedule' ? fromLocalInput(value.local) : Number.NaN;

  return (
    <section className="flex flex-col gap-3">
      <ChoiceCards
        legend={words.legend ?? t('pub.when.title')}
        value={value.mode}
        options={[
          { value: 'now', icon: 'zap', title: t('pub.when.now'), hint: words.nowHint ?? t('pub.when.now.hint') },
          { value: 'schedule', icon: 'calendar', title: t('pub.when.later'), hint: words.laterHint ?? t('pub.when.later.hint') },
        ]}
        onChange={(mode) => onChange(mode === 'now' ? { mode } : { mode, local: value.mode === 'schedule' ? value.local : firstTime(nowMs) })}
      />
      {value.mode === 'schedule' ? (
        <div className="sheet-tile flex flex-col gap-2 p-3">
          <p id={id} className="eyebrow">
            {t('pub.when.at')}
          </p>
          <ScheduleWheel
            local={value.local}
            fallback={firstTime(nowMs)}
            nowMs={nowMs}
            labelledBy={id}
            describedBy={`${statusId} ${hintId}`}
            onChange={(local) => onChange({ mode: 'schedule', local })}
          />
          <p id={statusId} role="status" className={problem ? 'flex items-center gap-1.5 text-xs font-medium text-critical-ink' : 'flex items-center gap-1.5 text-xs font-medium text-ink-800'}>
            {problem || Number.isFinite(at) ? <Icon name={problem ? 'alert' : 'clock'} size={12} className="shrink-0" /> : null}
            {problem ? t(problem) : Number.isFinite(at) && ownClock ? t('pub.when.goes', { time: ownClock.full(new Date(at).toISOString()) }) : ''}
          </p>
          <p id={hintId} className="text-xs leading-relaxed text-ink-600">
            {words.hint ?? t('pub.when.hint')}
          </p>
        </div>
      ) : null}
    </section>
  );
}

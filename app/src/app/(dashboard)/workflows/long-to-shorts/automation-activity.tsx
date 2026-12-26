'use client';

import { cn } from '@/lib/cn';
import { fullDate } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useLocale, useT } from '@/lib/prefs';
import type { AutomationStep } from '@/types/db';
import { Icon } from '@/components/ui/Icon';

import type { AutomationHeard } from './automation-shared';

const STEP_TONE: Record<AutomationStep, 'neutral' | 'ok' | 'bad' | 'info'> = {
  start: 'info',
  make: 'info',
  write: 'info',
  burn: 'info',
  schedule: 'info',
  done: 'ok',
  failed: 'bad',
};
/** A job's step in words: a stories run's, and a clips run's where the two differ (its clips made, its words written). */
const STORY_STEP: Record<AutomationStep, MessageKey> = {
  start: 'auto.step.start',
  make: 'auto.step.make',
  write: 'auto.step.write',
  burn: 'auto.step.burn',
  schedule: 'auto.step.schedule',
  done: 'auto.step.done',
  failed: 'auto.step.failed',
};
const CLIPS_STEP: Record<AutomationStep, MessageKey> = { ...STORY_STEP, make: 'auto.clipsStep.make', write: 'auto.clipsStep.write' };

/**
 * What an automation worked on, for the Automation tab: each video it picked up, when, the step it is at, and our word
 * for why one stopped. It reads nothing itself: the controls beside it read the automation once and hand it here
 * (`onHeard`); where they could not read it they say why, and this says nothing. The card around it carries the title.
 */
export function AutomationActivity({ heard, kind = 'stories' }: { heard: AutomationHeard | null; kind?: 'stories' | 'clips' }) {
  const t = useT();
  const locale = useLocale();
  if (heard === null) return <div className="skeleton h-24 rounded-in" aria-busy="true" />;
  if (heard.kind === 'failed') return null;
  const { view } = heard;
  if (!view.automation || view.recent.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-in border border-dashed border-ink-200 px-4 py-8 text-center">
        <span aria-hidden className="grid size-10 place-items-center rounded-full bg-white text-ink-500 ring-1 ring-ink-150">
          <Icon name="clock" size={18} />
        </span>
        <p className="max-w-xs text-body text-ink-600">{t('auto.fsx.recent.none')}</p>
      </div>
    );
  }
  return (
    <ol className="flex flex-col">
      {view.recent.map((video) => (
        <li key={`${video.title}-${video.at}`} className="flex items-start gap-3 border-t border-ink-900/[0.06] py-3 first:border-t-0 first:pt-0">
          <StepMark step={video.step} />
          <span className="min-w-0 flex-1">
            <span dir="auto" className="align-page block truncate text-body font-semibold text-ink-900">
              {video.title || t('lts.channel.untitled')}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
              <span className="text-ink-600">{fullDate(video.at, locale)}</span>
              {/* a painted dot, not a typed one: a glyph is words, and words on glass are ink-600 or darker */}
              <span aria-hidden className="size-1 shrink-0 rounded-full bg-ink-400" />
              <span className={cn('font-medium', STEP_INK[STEP_TONE[video.step]])}>{t(kind === 'clips' ? CLIPS_STEP[video.step] : STORY_STEP[video.step])}</span>
            </span>
            {video.why && video.step === 'failed' ? <span className="mt-1 block text-xs text-critical-ink">{t(video.why)}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A step's words in its state's ink: done, stopped, or on its way. */
const STEP_INK: Record<'neutral' | 'ok' | 'bad' | 'info', string> = { neutral: 'text-ink-700', ok: 'text-success-ink', bad: 'text-critical-ink', info: 'text-info-ink' };

/** A video's step as a mark beside it: a check once it is done, a cross where it stopped, a clock while it moves on. */
function StepMark({ step }: { step: AutomationStep }) {
  const tone = STEP_TONE[step];
  const look =
    tone === 'ok'
      ? { icon: 'check' as const, ring: 'bg-success-wash text-success-ink ring-success-line' }
      : tone === 'bad'
        ? { icon: 'close' as const, ring: 'bg-critical-wash text-critical-ink ring-critical-line' }
        : { icon: 'clock' as const, ring: 'bg-info-wash text-info-ink ring-info-line' };
  return (
    <span aria-hidden className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ring-1 ring-inset', look.ring)}>
      <Icon name={look.icon} size={13} strokeWidth={2.5} />
    </span>
  );
}

'use client';

import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { CLIPS_COUNTS, CLIPS_LENGTHS, PROCESSING_OPTION_ORDER, processingOptionState, type ProcessingOptionId } from '@/lib/templates/content-repost/options';
import { CLIPS_QUALITIES } from '@/lib/templates/content-repost/quality';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Pills } from '@/components/ui/Pills';
import { OptionSoonBadge } from '@/components/ui/SoonBadge';

import type { SetupDraft } from './setup-model';
import { ROW, TileIcon, type Change } from './setup-parts';
import { StoryProcessing } from './storyx-steps';

/**
 * ── How a run is made, as the Customise window draws it (ADR-114 #7) ────────
 *
 * The step shows what the product means to offer and offers only what works: a
 * registry answers which is which, never this file (ADR-058). It reads the
 * draft and says what changed. Where the clips are meant to go is
 * `setup-publishing-step.tsx`.
 */

type LockedOption = Exclude<ProcessingOptionId, 'picture' | 'count' | 'length'>;

const OPTION_WORDS = {
  shape: { icon: 'thumbnail', name: 'runsetup.proc.shape', now: 'runsetup.proc.shape.now', soon: 'runsetup.proc.shape.soon' },
  captions: { icon: 'captions', name: 'runsetup.proc.captions', now: 'runsetup.proc.captions.now', soon: 'runsetup.proc.captions.soon' },
  frame: { icon: 'user', name: 'runsetup.proc.frame', now: 'runsetup.proc.frame.now', soon: 'runsetup.proc.frame.soon' },
} as const satisfies Record<LockedOption, { icon: IconName; name: MessageKey; now: MessageKey; soon: MessageKey }>;

const isLocked = (id: ProcessingOptionId): id is LockedOption => id !== 'picture' && id !== 'count' && id !== 'length';

/** How the run is made: a stories run's own choices (StoryX, `storyx-steps.tsx`), or a clips run's. */
export function ProcessingStep({ draft, onChange }: { draft: SetupDraft; onChange: Change }) {
  return draft.format === 'stories' ? <StoryProcessing draft={draft} onChange={onChange} /> : <ClipProcessing draft={draft} onChange={onChange} />;
}

/**
 * How the clips are made: the three choices the installed engine takes (which picture, how many clips, how long
 * they last at least), then every other choice with what a run does today and what waits to be built.
 */
function ClipProcessing({ draft, onChange }: { draft: SetupDraft; onChange: Change }) {
  const t = useT();
  const base = useSteadyId();
  const waiting = PROCESSING_OPTION_ORDER.filter(isLocked).filter((id) => processingOptionState(id) === 'soon');

  return (
    <div className="flex flex-col gap-5">
      <Pills
        legend={t('clips.quality.label')}
        value={draft.quality}
        options={CLIPS_QUALITIES.map((quality) => ({ value: quality, label: t(`clips.quality.${quality}`) }))}
        onChange={(quality) => onChange({ quality })}
        hint={t(`clips.quality.hint.${draft.quality}`)}
      />
      <Pills
        legend={t('runsetup.proc.count')}
        value={draft.count}
        options={CLIPS_COUNTS.map((count) => ({
          value: count,
          label: (
            <>
              <span aria-hidden className="tnum">
                {count}
              </span>
              <span className="sr-only">{t('runsetup.proc.count.option', { n: count })}</span>
            </>
          ),
        }))}
        onChange={(count) => onChange({ count })}
        hint={t('runsetup.proc.count.hint')}
      />
      <Pills
        legend={t('runsetup.proc.length')}
        value={draft.seconds}
        options={CLIPS_LENGTHS.map((seconds) => ({
          value: seconds,
          label: seconds < 60 ? t('runsetup.proc.length.seconds', { n: seconds }) : t('runsetup.proc.length.minutes', { n: seconds / 60 }),
        }))}
        onChange={(seconds) => onChange({ seconds })}
        hint={t('runsetup.proc.length.hint')}
      />

      <ul className="flex flex-col">
        {waiting.map((id) => {
          const words = OPTION_WORDS[id];
          return (
            <li key={id} className={ROW}>
              <div role="group" aria-labelledby={`${base}-${id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <TileIcon name={words.icon} />
                <div className="min-w-[min(100%,11rem)] flex-1">
                  <p id={`${base}-${id}`} className="text-body font-semibold text-ink-900">
                    {t(words.name)}
                  </p>
                  <p className="text-xs text-ink-700">
                    <span className="text-ink-600">{t('runsetup.proc.today')}: </span>
                    {t(words.now)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-600">
                  <span>{t(words.soon)}</span>
                  <OptionSoonBadge id={id} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="info" size={12} className="mt-[2px] shrink-0" />
        {t('runsetup.proc.note')}
      </p>
    </div>
  );
}

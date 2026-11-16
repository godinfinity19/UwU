'use client';

import { useId, type ReactNode, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import type { Translator } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { MAX_LINK_LENGTH, youtubeVideoId } from '@/lib/templates/content-repost/link';
import { CLIPS_COUNTS, PROCESSING_OPTION_ORDER, processingOptionState, type ProcessingOptionId } from '@/lib/templates/content-repost/options';
import { CLIPS_QUALITIES } from '@/lib/templates/content-repost/quality';
import { SOURCE_ORDER, SOURCE_REGISTRY, sourceState, type SourceEntry, type SourceId } from '@/lib/templates/content-repost/sources';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { OptionSoonBadge, SourceSoonBadge, TemplateSoonBadge } from '@/components/ui/SoonBadge';

import type { SetupDraft, StepProblem } from './setup-model';
import { CHOSEN, ROW, TILE, TileIcon, type Change } from './setup-parts';

/**
 * ── The setup window's first three steps, as it draws them (ADR-114 #5 to #7) ─
 *
 * Each step shows what the product means to offer there and offers only what
 * works: a registry answers which is which, never this file (ADR-058). The
 * window owns the draft and the order of the steps (`setup-model.ts`); a step
 * here reads the draft and says what changed. The publishing and the review
 * are `setup-publishing-step.tsx` and `setup-review-step.tsx`.
 */

/** A source's name: the brand, the same in every language, or our words for one that is not a brand. */
function sourceName(t: Translator, id: SourceId): string {
  const entry: SourceEntry = SOURCE_REGISTRY[id];
  return entry.name ?? (entry.nameKey ? t(entry.nameKey) : id);
}

/* ── 1 · the mode ──────────────────────────────────────────────────────────── */

/** One video now is the mode a pasted link chose; full automation is drawn beside it, locked. */
export function ModeStep() {
  const t = useT();
  const autoId = useId();
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      <li>
        <div className={cn(TILE, CHOSEN)}>
          <div className="flex items-start justify-between gap-2">
            <TileIcon name="link" />
            <StatusPill tone="ok">{t('runsetup.mode.chosen')}</StatusPill>
          </div>
          <h4 className="text-card font-semibold text-ink-900">{t('runsetup.mode.manual.title')}</h4>
          <p className="text-body text-ink-700">{t('runsetup.mode.manual.body')}</p>
        </div>
      </li>
      <li>
        <div role="group" aria-labelledby={autoId} aria-disabled="true" className={TILE}>
          <div className="flex items-start justify-between gap-2">
            <TileIcon name="zap" muted />
            <TemplateSoonBadge id="content-repost" />
          </div>
          <h4 id={autoId} className="text-card font-semibold text-ink-700">
            {t('runsetup.mode.auto.title')}
          </h4>
          <p className="text-body text-ink-600">{t('runsetup.mode.auto.body')}</p>
        </div>
      </li>
    </ul>
  );
}

/* ── 2 · the source ────────────────────────────────────────────────────────── */

/**
 * Where the video is: the sources the product means to take, the one a run can fetch today, its link, and the
 * person's word that the video is theirs to reuse. `problem` is what holds the person here, said only once they
 * have tried to go on.
 */
export function SourceStep({
  draft,
  onChange,
  problem,
  linkField,
  rightsField,
}: {
  draft: SetupDraft;
  onChange: Change;
  problem: StepProblem | null;
  linkField: RefObject<HTMLInputElement | null>;
  rightsField: RefObject<HTMLInputElement | null>;
}) {
  const t = useT();
  const pickId = useId();
  const fieldId = useId();
  const hintId = useId();
  const whyId = useId();
  const channelId = useId();
  const wrong = draft.link.trim() !== '' && youtubeVideoId(draft.link) === null;

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby={pickId}>
        <h4 id={pickId} className="eyebrow mb-2">
          {t('runsetup.source.pick')}
        </h4>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SOURCE_ORDER.map((id) => (
            <SourceTile key={id} id={id} />
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="eyebrow">
          {t('clips.link.label')}
        </label>
        <input
          ref={linkField}
          id={fieldId}
          value={draft.link}
          onChange={(event) => onChange({ link: event.target.value })}
          // text, not url: a link pasted without its https:// is still a video's link
          type="text"
          inputMode="url"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_LINK_LENGTH}
          placeholder="https://www.youtube.com/watch?v=…"
          aria-invalid={wrong || undefined}
          aria-describedby={hintId}
          className={inputClass}
        />
        <p id={hintId} className={cn('text-xs', wrong ? 'text-critical-ink' : 'text-ink-600')}>
          {wrong ? t('clips.link.invalid') : t('clips.link.hint')}
        </p>
        <div role="group" aria-labelledby={channelId} aria-disabled="true" className="flex flex-wrap items-center justify-between gap-2 rounded-in border border-dashed border-ink-300 px-3 py-2.5">
          <span id={channelId} className="flex items-center gap-2 text-body text-ink-600">
            <Icon name="platforms" size={14} className="shrink-0" />
            {t('runsetup.source.channel')}
          </span>
          <TemplateSoonBadge id="content-repost" />
        </div>
      </div>

      <label className="flex items-start gap-2.5">
        <input
          ref={rightsField}
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-brand-600"
          checked={draft.rights}
          onChange={(event) => onChange({ rights: event.target.checked })}
          aria-describedby={whyId}
        />
        <span className="min-w-0">
          <span className="block text-body font-medium text-ink-900">{t('runsetup.source.rights')}</span>
          <span id={whyId} className="mt-0.5 block text-xs text-ink-600">
            {t('runsetup.source.rights.why')}
          </span>
        </span>
      </label>

      {problem ? (
        <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
          {t(`runsetup.problem.${problem}`)}
        </p>
      ) : null}
    </div>
  );
}

/** One source: the one a run can fetch is marked chosen, each of the others says it is not built. */
function SourceTile({ id }: { id: SourceId }) {
  const t = useT();
  const nameId = useId();
  const name = sourceName(t, id);
  if (sourceState(id) === 'built') {
    return (
      <li>
        <div className={cn('glass-tile flex h-full items-center gap-2 rounded-in px-3 py-2.5', CHOSEN)}>
          <Icon name="check" size={14} strokeWidth={2.25} className="shrink-0 text-success-ink" />
          <bdi className="min-w-0 break-words text-body font-semibold text-ink-900">{name}</bdi>
        </div>
      </li>
    );
  }
  return (
    <li>
      <div role="group" aria-labelledby={nameId} aria-disabled="true" className="glass-tile flex h-full items-center justify-between gap-2 rounded-in px-3 py-2.5">
        <bdi id={nameId} className="min-w-0 break-words text-body text-ink-600">
          {name}
        </bdi>
        <SourceSoonBadge id={id} />
      </div>
    </li>
  );
}

/* ── 3 · the processing ────────────────────────────────────────────────────── */

type LockedOption = Exclude<ProcessingOptionId, 'picture' | 'count'>;

const OPTION_WORDS = {
  shape: { icon: 'thumbnail', name: 'runsetup.proc.shape', now: 'runsetup.proc.shape.now', soon: 'runsetup.proc.shape.soon' },
  captions: { icon: 'captions', name: 'runsetup.proc.captions', now: 'runsetup.proc.captions.now', soon: 'runsetup.proc.captions.soon' },
  length: { icon: 'clock', name: 'runsetup.proc.length', now: 'runsetup.proc.length.now', soon: 'runsetup.proc.length.soon' },
  frame: { icon: 'user', name: 'runsetup.proc.frame', now: 'runsetup.proc.frame.now', soon: 'runsetup.proc.frame.soon' },
} as const satisfies Record<LockedOption, { icon: IconName; name: MessageKey; now: MessageKey; soon: MessageKey }>;

const isLocked = (id: ProcessingOptionId): id is LockedOption => id !== 'picture' && id !== 'count';

/**
 * How the clips are made: the two choices the installed engine takes (which picture, how many clips), then
 * every other choice with what a run does today and what waits to be built.
 */
export function ProcessingStep({ draft, onChange }: { draft: SetupDraft; onChange: Change }) {
  const t = useT();
  const base = useId();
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

/**
 * One choice among a few, as capsules. Native radios: the arrow keys, the focus and the group's name come from
 * the platform. The line under them says what the chosen one costs and gives.
 */
function Pills<V extends string | number>({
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
  hint: string;
}) {
  const name = useId();
  const hintId = useId();
  return (
    <fieldset aria-describedby={hintId} className="min-w-0">
      <legend className="eyebrow mb-2">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'inline-flex h-[32px] min-w-[40px] cursor-pointer items-center justify-center rounded-full border px-3 text-sm font-medium transition-colors duration-150 ease-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40',
              value === option.value ? 'border-brand-500 bg-white text-ink-900' : 'border-ink-200 bg-white/70 text-ink-600 hover:text-ink-900',
            )}
          >
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
      <p id={hintId} className="mt-2 text-xs text-ink-600">
        {hint}
      </p>
    </fieldset>
  );
}

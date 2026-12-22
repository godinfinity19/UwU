'use client';

import { useId, type ReactNode, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import type { Translator } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { MAX_LINK_LENGTH, youtubeVideoId } from '@/lib/templates/content-repost/link';
import { CLIPS_COUNTS, CLIPS_LENGTHS, PROCESSING_OPTION_ORDER, processingOptionState, type ProcessingOptionId } from '@/lib/templates/content-repost/options';
import { CLIPS_QUALITIES } from '@/lib/templates/content-repost/quality';
import { SOURCE_ORDER, SOURCE_REGISTRY, sourceState, YOUTUBE_TAKES, type SourceEntry, type SourceId } from '@/lib/templates/content-repost/sources';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { Pills } from '@/components/ui/Pills';
import { OptionSoonBadge, SourceSoonBadge, TemplateSoonBadge } from '@/components/ui/SoonBadge';

import type { SetupDraft, StepProblem } from './setup-model';
import { ChannelPicker, DoorPicker } from './setup-owner-file';
import { CHOSEN, ROW, TILE, TileIcon, type AccountsState, type Change } from './setup-parts';
import { StoryProcessing } from './storyx-steps';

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

/** The field each problem of the source step is about: the one handed to the person when it holds them. */
export type SourceFields = Readonly<Record<StepProblem, RefObject<HTMLInputElement | null>>>;

/**
 * Where the video is: the sources the product means to take, and the one a run can take today. A YouTube video is
 * taken from its owner's file (ADR-173): the channel it is on, which video, and the door its file comes in by. On
 * the link path (`YOUTUBE_TAKES`), its link and the person's word that it is theirs to reuse. `problem` is what
 * holds the person here, said only once they have tried to go on.
 */
export function SourceStep({
  draft,
  onChange,
  problem,
  accounts,
  fields,
}: {
  draft: SetupDraft;
  onChange: Change;
  problem: StepProblem | null;
  accounts: AccountsState;
  fields: SourceFields;
}) {
  const t = useT();
  const pickId = useId();
  const ownerFile = YOUTUBE_TAKES === 'owner-file';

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

      {ownerFile ? <ChannelPicker draft={draft} onChange={onChange} accounts={accounts} field={fields.channel} /> : null}
      <LinkField draft={draft} onChange={onChange} field={fields.link} ownerFile={ownerFile} />
      {ownerFile ? <DoorPicker /> : <RightsField draft={draft} onChange={onChange} field={fields.rights} />}

      {problem ? (
        <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
          {t(`runsetup.problem.${problem}`)}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The video's link: which video on the person's channel, or, on the link path, the video to fetch, beside the
 * locked row that promised a video from the connected channel.
 */
function LinkField({ draft, onChange, field, ownerFile }: { draft: SetupDraft; onChange: Change; field: RefObject<HTMLInputElement | null>; ownerFile: boolean }) {
  const t = useT();
  const fieldId = useId();
  const hintId = useId();
  const channelId = useId();
  const wrong = draft.link.trim() !== '' && youtubeVideoId(draft.link) === null;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="eyebrow">
        {t(ownerFile ? 'runsetup.which.label' : 'clips.link.label')}
      </label>
      <input
        ref={field}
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
        {wrong ? t('clips.link.invalid') : t(ownerFile ? 'runsetup.which.hint' : 'clips.link.hint')}
      </p>
      {ownerFile ? null : (
        <div role="group" aria-labelledby={channelId} aria-disabled="true" className="flex flex-wrap items-center justify-between gap-2 rounded-in border border-dashed border-ink-300 px-3 py-2.5">
          <span id={channelId} className="flex items-center gap-2 text-body text-ink-600">
            <Icon name="platforms" size={14} className="shrink-0" />
            {t('runsetup.source.channel')}
          </span>
          <TemplateSoonBadge id="content-repost" />
        </div>
      )}
    </div>
  );
}

/** The person's word that the video is theirs to reuse: the link path's only (ADR-173). */
function RightsField({ draft, onChange, field }: { draft: SetupDraft; onChange: Change; field: RefObject<HTMLInputElement | null> }) {
  const t = useT();
  const whyId = useId();
  return (
    <label className="flex items-start gap-2.5">
      <input
        ref={field}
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

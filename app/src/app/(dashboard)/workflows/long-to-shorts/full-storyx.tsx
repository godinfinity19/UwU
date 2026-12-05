'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import type { RecentVideo, StoryAutomationView } from '@/lib/automation/automations';
import { defaultStoriesSettings, type StoriesSettings } from '@/lib/automation/settings';
import type { MessageKey } from '@/lib/messages';
import { fullDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { CLIPS_QUALITIES, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import { STORY_COUNTS, STORY_GAP, STORY_STYLES } from '@/lib/templates/content-repost/stories';
import { isolate } from '@/lib/text';
import type { AutomationStep } from '@/types/db';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { ChannelIdentity, channelOptions } from '@/components/ui/ChannelIdentity';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Segmented } from '@/components/ui/Segmented';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Switch } from '@/components/ui/Switch';

import { fromLocalInput, toLocalInput } from '../publish/draft';
import { GapField } from '../publish/gap-field';
import { ScheduleWheel } from '../publish/schedule-wheel';
import { gapMinutesOf, type GapDraft } from '../publish/story-model';
import { StoryPanel } from '../publish/story-panel';

import { useClipsSource } from '../clips-source';

/**
 * ── Full StoryX, working (ADR-139, ADR-141) ──────────────────────────────────
 *
 * The controls the band drew locked, now real: the switch that turns the automation on, the channel it watches (a
 * control that opens the window where it is chosen, with the way to the channel's videos tab), and the window of its
 * settings. Turning it on from off opens the window when it needs the person's statement or somewhere for the stories
 * to go; turning it off saves at once. What it worked on lives in the Automation tab (`AutomationActivity`), not in
 * the band: the owner read a list of jobs titled "Latest videos" as the channel's list (2026-11-29). There the
 * controls stand beside that list and hand it what they read (`onHeard`), so the two never disagree and the automation
 * is read once. Every word the server says comes back as it said it; nothing here pretends a save happened.
 */

const STEP_TONE: Record<AutomationStep, 'neutral' | 'ok' | 'bad' | 'info'> = {
  start: 'info',
  make: 'info',
  write: 'info',
  burn: 'info',
  schedule: 'info',
  done: 'ok',
  failed: 'bad',
};
const DAY_MINUTES = 24 * 60;

/** What the Automation tab reads of either automation: whether there is one, and its last videos. */
export type ActivityView = { readonly automation: { readonly enabled: boolean } | null; readonly recent: readonly RecentVideo[] };

/** What an automation's controls tell what stands beside them: the automation as last read or saved, or that it could not be read. */
export type AutomationHeard = { readonly kind: 'read'; readonly view: ActivityView } | { readonly kind: 'failed' };

/**
 * Hands `onHeard` what the controls hold: the view each time it is read or saved, or the failure when the first read
 * failed. The callback is read through a ref, so a caller may pass a new function on every render without reading
 * the automation again.
 */
export function useTellHeard(view: ActivityView | null, problem: MessageKey | null, onHeard: ((heard: AutomationHeard) => void) | undefined): void {
  const tell = useRef(onHeard);
  useEffect(() => {
    tell.current = onHeard;
  });
  useEffect(() => {
    if (view) tell.current?.({ kind: 'read', view });
    else if (problem) tell.current?.({ kind: 'failed' });
  }, [view, problem]);
}

/** The picture a run fetches, as the setup window offers it: the three choices and the line that says what each costs. */
export function QualityField({ value, onChange }: { value: ClipsQuality; onChange: (quality: ClipsQuality) => void }) {
  const t = useT();
  return (
    <Field title={t('clips.quality.label')}>
      <Segmented
        label={t('clips.quality.label')}
        value={value}
        onChange={onChange}
        items={CLIPS_QUALITIES.map((quality) => ({ key: quality, label: t(`clips.quality.${quality}`) }))}
        grow
      />
      <p className="mt-2 text-xs text-ink-600">{t(`clips.quality.hint.${value}`)}</p>
    </Field>
  );
}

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

export function gapDraftOf(minutes: number): GapDraft {
  if (minutes % DAY_MINUTES === 0 && minutes / DAY_MINUTES <= STORY_GAP.daysMax) return { mode: 'days', days: minutes / DAY_MINUTES };
  return { mode: 'time', hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) };
}

type Draft = { readonly accountId: string; readonly settings: StoriesSettings; readonly rights: boolean };

export function FullStoryXControls({
  installId,
  onChannel,
  onHeard,
}: {
  installId: string | null;
  onChannel?: () => void;
  /** told what the controls read or saved, for the list beside them (the Automation tab) */
  onHeard?: (heard: AutomationHeard) => void;
}) {
  const t = useT();
  const { automation: source } = useClipsSource();
  const [view, setView] = useState<StoryAutomationView | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [windowFor, setWindowFor] = useState<'edit' | 'turn-on' | null>(null);
  const [busy, setBusy] = useState(false);
  useTellHeard(view, problem, onHeard);

  useEffect(() => {
    if (!installId) return;
    let live = true;
    void source.read(installId).then((answer) => {
      if (!live) return;
      if (answer.ok) setView(answer.value);
      else setProblem(answer.key);
    });
    return () => {
      live = false;
    };
  }, [installId, source]);

  const save = useCallback(
    async (draft: Draft, enabled: boolean): Promise<boolean> => {
      if (!installId) return false;
      setBusy(true);
      const answer = await source.save({ installId, accountId: draft.accountId, settings: draft.settings, enabled, rights: draft.rights });
      setBusy(false);
      if (!answer.ok) {
        setProblem(answer.key);
        return false;
      }
      setProblem(null);
      setView(answer.value);
      return true;
    },
    [installId, source],
  );

  if (!installId) return <Note words={t('auto.fsx.notSetUp')} />;
  if (!view) return problem ? <Note words={t(problem)} tone="bad" /> : <div className="skeleton h-24 rounded-in" aria-busy="true" />;

  const automation = view.automation;
  const on = automation?.enabled ?? false;
  const channel = view.sources.find((source) => source.id === automation?.sourceAccountId) ?? null;
  const current: Draft = {
    accountId: automation?.sourceAccountId ?? view.sources[0]?.id ?? '',
    settings: automation?.settings ?? defaultStoriesSettings(),
    rights: false,
  };
  const ready = automation?.rightsAt !== null && automation?.rightsAt !== undefined && Boolean(channel) && current.settings.destinations.length > 0;

  const toggle = (next: boolean): void => {
    if (!next) void save(current, false);
    else if (ready) void save(current, true);
    else setWindowFor('turn-on');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sub font-semibold text-ink-900">{t('auto.fsx.enable')}</span>
        <div className="flex items-center gap-2.5">
          <StatusPill tone={on ? 'ok' : 'muted'}>{t(on ? 'auto.fsx.on' : 'auto.fsx.off')}</StatusPill>
          <Switch checked={on} onCheckedChange={toggle} disabled={busy || view.sources.length === 0} aria-label={t('auto.fsx.enable')} />
        </div>
      </div>
      <div>
        <span className="mb-2 block text-card font-semibold text-ink-900">{t('auto.fsx.source')}</span>
        {/* the channel as the band drew it, now a control: it opens the window where the channel is chosen */}
        <button
          type="button"
          onClick={() => setWindowFor('edit')}
          disabled={view.sources.length === 0}
          className="flex h-12 w-full items-center gap-3 rounded-in bg-white px-3.5 text-start ring-1 ring-ink-150 transition-[box-shadow] duration-150 ease-brand hover:ring-ink-200 disabled:cursor-not-allowed"
        >
          {channel ? (
            // the channel as YouTube shows it; not a link here, since the button opens the settings window
            <ChannelIdentity channel={channel} size="sm" linked={false} className="flex-1" />
          ) : (
            <>
              <PlatformLogo id="youtube" box="size-8 shrink-0 rounded-full ring-1 ring-ink-150" />
              <span className="min-w-0 flex-1 truncate text-body text-ink-600">
                {view.sources.length === 0 ? t('auto.fsx.source.none') : t('auto.fsx.source.pick')}
              </span>
            </>
          )}
          <Icon name="settings" size={15} className="shrink-0 text-ink-500" />
          <span className="sr-only">{t('auto.fsx.settings')}</span>
        </button>
        {channel && onChannel ? (
          <Button variant="ghost" size="sm" icon="play" className="mt-2" onClick={onChannel}>
            {t('auto.fsx.channelVideos')}
          </Button>
        ) : null}
      </div>
      {problem ? <Note words={t(problem)} tone="bad" /> : null}
      {on && channel ? <Note words={t('auto.fsx.watching', { channel: isolate(channel.name) })} /> : null}
      <SettingsWindow
        open={windowFor !== null}
        turningOn={windowFor === 'turn-on' || (windowFor === 'edit' && !on)}
        view={view}
        initial={current}
        busy={busy}
        onClose={() => setWindowFor(null)}
        onSave={async (draft, enabled) => {
          if (await save(draft, enabled)) setWindowFor(null);
        }}
      />
    </div>
  );
}

export function Note({ words, tone = 'quiet' }: { words: string; tone?: 'quiet' | 'bad' }) {
  return (
    <p role={tone === 'bad' ? 'alert' : undefined} className={tone === 'bad' ? 'text-xs leading-relaxed text-critical-ink' : 'flex items-start gap-2 text-xs leading-relaxed text-ink-600'}>
      {tone === 'quiet' ? <Icon name="info" size={13} className="mt-[2px] shrink-0" /> : null}
      {words}
    </p>
  );
}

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

function SettingsWindow({
  open,
  turningOn,
  view,
  initial,
  busy,
  onClose,
  onSave,
}: {
  open: boolean;
  turningOn: boolean;
  view: StoryAutomationView;
  initial: Draft;
  busy: boolean;
  onClose: () => void;
  onSave: (draft: Draft, enabled: boolean) => Promise<void>;
}) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(initial);
  const [nowMs] = useState(() => Date.now());
  const rightsId = useId();
  const firstId = useId();
  const firstNote = useId();
  // a window opened again starts from what is saved
  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);

  const set = (settings: Partial<StoriesSettings>): void => setDraft((before) => ({ ...before, settings: { ...before.settings, ...settings } }));
  const { settings } = draft;
  const publish = settings.publish;
  const firstLocal = publish.mode === 'timeline' ? toLocalInput(Date.parse(publish.firstAt)) : toLocalInput(nowMs + 3600_000);
  const toggleAccount = (id: string, on: boolean): void =>
    set({ destinations: on ? [...settings.destinations, id] : settings.destinations.filter((chosen) => chosen !== id) });
  const enabled = turningOn ? true : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('auto.fsx.window')}
      sub={t('auto.fsx.window.sub')}
      fit
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void onSave(draft, enabled ?? false)} disabled={busy || (turningOn && !draft.rights)}>
            {t(turningOn ? 'auto.fsx.saveOn' : 'auto.fsx.save')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field title={t('auto.fsx.source')}>
          <SpringSelect
            aria-label={t('auto.fsx.source')}
            value={draft.accountId}
            options={channelOptions(view.sources)}
            onChange={(accountId) => setDraft((before) => ({ ...before, accountId }))}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field title={t('auto.fsx.style')}>
            <Segmented
              label={t('auto.fsx.style')}
              value={settings.style}
              onChange={(style) => set({ style })}
              items={STORY_STYLES.map((style) => ({ key: style, label: t(`runsetup.story.${style}`) }))}
              grow
            />
          </Field>
          <Field title={t('auto.fsx.count')}>
            <SpringSelect
              aria-label={t('auto.fsx.count')}
              value={String(settings.count)}
              options={STORY_COUNTS.map((count) => ({ value: String(count), label: String(count) }))}
              onChange={(count) => set({ count: Number(count) })}
            />
          </Field>
        </div>
        <QualityField value={settings.quality} onChange={(quality) => set({ quality })} />
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-body font-semibold text-ink-900">{t('auto.fsx.hooks')}</span>
            <span className="block text-xs text-ink-600">{t('auto.fsx.hooks.why')}</span>
          </span>
          <Switch checked={settings.hooks} onCheckedChange={(hooks) => set({ hooks })} aria-label={t('auto.fsx.hooks')} />
        </label>
        <Field title={t('auto.fsx.accounts')}>
          {view.accounts.length === 0 ? (
            <p className="text-xs text-ink-600">{t('auto.fsx.accounts.none')}</p>
          ) : (
            <ul className="flex flex-col">
              {view.accounts.map((account) => (
                <li key={account.id} className="flex items-center justify-between gap-3 border-t border-ink-900/[0.06] py-2 first:border-t-0">
                  <span className="min-w-0 flex-1 truncate text-body text-ink-900">
                    <bdi dir="auto">{account.name}</bdi>
                    <span className="ms-2 text-xs text-ink-600">{account.platform === 'facebook' ? 'Facebook' : 'Instagram'}</span>
                  </span>
                  <Switch checked={settings.destinations.includes(account.id)} onCheckedChange={(on) => toggleAccount(account.id, on)} aria-label={account.name} />
                </li>
              ))}
            </ul>
          )}
        </Field>
        {view.accounts.some((account) => account.platform === 'facebook') ? (
          <StoryPanel platform="facebook" options={settings.stories.facebook} onChange={(facebook) => set({ stories: { ...settings.stories, facebook } })} />
        ) : null}
        {view.accounts.some((account) => account.platform === 'instagram') ? (
          <StoryPanel platform="instagram" options={settings.stories.instagram} onChange={(instagram) => set({ stories: { ...settings.stories, instagram } })} />
        ) : null}
        <Field title={t('auto.fsx.publish')}>
          <Segmented
            label={t('auto.fsx.publish')}
            value={publish.mode}
            onChange={(mode) =>
              set({ publish: mode === 'drafts' ? { mode } : { mode, firstAt: new Date(fromLocalInput(firstLocal)).toISOString(), gapMinutes: STORY_GAP.defaultMinutes } })
            }
            items={[
              { key: 'timeline', label: t('auto.fsx.timeline') },
              { key: 'drafts', label: t('auto.fsx.drafts') },
            ]}
            grow
          />
          {publish.mode === 'drafts' ? (
            <p className="mt-2 text-xs text-ink-600">{t('auto.fsx.drafts.why')}</p>
          ) : (
            <div className="mt-3 flex flex-col gap-3">
              <span id={firstId} className="text-sm font-semibold text-ink-900">
                {t('auto.fsx.first')}
              </span>
              <span id={firstNote} className="sr-only">
                {t('auto.fsx.first')}
              </span>
              <ScheduleWheel
                local={firstLocal}
                fallback={toLocalInput(nowMs + 3600_000)}
                nowMs={nowMs}
                labelledBy={firstId}
                describedBy={firstNote}
                onChange={(local) => set({ publish: { ...publish, firstAt: new Date(fromLocalInput(local)).toISOString() } })}
              />
              <span className="text-sm font-semibold text-ink-900">{t('auto.fsx.gap')}</span>
              <GapField
                value={gapDraftOf(publish.gapMinutes)}
                onChange={(gap) => {
                  const minutes = gapMinutesOf(gap);
                  if (minutes !== null && minutes >= STORY_GAP.minMinutes) set({ publish: { ...publish, gapMinutes: minutes } });
                }}
              />
            </div>
          )}
        </Field>
        {turningOn ? (
          <label htmlFor={rightsId} className="sheet-note flex items-start gap-3 rounded-in p-3.5">
            <input
              id={rightsId}
              type="checkbox"
              checked={draft.rights}
              onChange={(event) => setDraft((before) => ({ ...before, rights: event.target.checked }))}
              className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--brand-600)]"
            />
            <span>
              <span className="block text-body font-semibold text-ink-900">{t('auto.rights')}</span>
              <span className="block text-xs text-ink-600">{t('auto.rights.why')}</span>
            </span>
          </label>
        ) : null}
      </div>
    </Modal>
  );
}

export function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="mb-2 block text-sm font-semibold text-ink-900">{title}</span>
      {children}
    </div>
  );
}

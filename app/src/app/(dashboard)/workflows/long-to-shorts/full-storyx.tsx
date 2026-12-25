'use client';

import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import type { RecentVideo, StoryAutomationView } from '@/lib/automation/automations';
import { defaultStoriesSettings } from '@/lib/automation/defaults';
import type { StoriesSettings } from '@/lib/automation/settings';
import type { MessageKey } from '@/lib/messages';
import { fullDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { useSteadyId } from '@/lib/steady-id';
import { automationStanding } from '@/lib/templates/content-repost/automatic';
import { STORY_COUNTS, STORY_STYLES } from '@/lib/templates/content-repost/stories';
import type { AutomationStep } from '@/types/db';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { channelOptions } from '@/components/ui/ChannelIdentity';
import { platformNameOf } from '@/components/ui/PlatformLogo';
import { Segmented } from '@/components/ui/Segmented';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Switch } from '@/components/ui/Switch';

import { StoryPanel } from '../publish/story-panel';

import { useClipsSource } from '../clips-source';
import { AutomationHead, Note, ReadFailed } from './automation-head';
import { AutomationFooter, Field, PublishTime, QualityField, useAutomation, type AutomationDraft, type AutomationHeard, type ActivityView } from './automation-shared';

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

type Draft = AutomationDraft<StoriesSettings>;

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
  const { installsUnread } = useWorkspace();
  const { automation: source } = useClipsSource();
  const { view, problem, busy, windowFor, setWindowFor, save, readAgain, on, channel, current, toggle } = useAutomation({
    installId,
    source,
    defaults: defaultStoriesSettings,
    onHeard,
  });

  // with the installs unread it may well be set up already
  if (!installId) return <Note words={t(installsUnread ? 'state.incomplete.title' : 'auto.fsx.notSetUp')} />;
  if (!view) return problem ? <ReadFailed words={t(problem)} onRetry={readAgain} /> : <div className="skeleton h-24 rounded-in" aria-busy="true" />;

  const standing = automationStanding(on);

  return (
    <div className="flex flex-col gap-4">
      <AutomationHead
        label={t('auto.fsx.enable')}
        standing={standing}
        busy={busy}
        sources={view.sources.length}
        channel={channel}
        problem={problem}
        onToggle={toggle}
        onOpen={() => setWindowFor('edit')}
        onChannelVideos={onChannel}
      />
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

export function SettingsWindow({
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
  const rightsId = useSteadyId();
  // a window opened again starts from what is saved
  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);

  const set = (settings: Partial<StoriesSettings>): void => setDraft((before) => ({ ...before, settings: { ...before.settings, ...settings } }));
  const { settings } = draft;
  const publish = settings.publish;
  const toggleAccount = (id: string, on: boolean): void =>
    set({ destinations: on ? [...settings.destinations, id] : settings.destinations.filter((chosen) => chosen !== id) });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('auto.fsx.window')}
      sub={t('auto.fsx.window.sub')}
      fit
      footer={<AutomationFooter turningOn={turningOn} busy={busy} agreed={draft.rights} onClose={onClose} onSave={() => void onSave(draft, true)} />}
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
                    <span className="ms-2 text-xs text-ink-600">{platformNameOf(account.platform)}</span>
                  </span>
                  <Switch checked={settings.destinations.includes(account.id)} onCheckedChange={(on) => toggleAccount(account.id, on)} aria-label={`${account.name} ${platformNameOf(account.platform)}`} />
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
        <PublishTime publish={publish} nowMs={nowMs} onChange={(next) => set({ publish: next })} words={{ drafts: 'auto.fsx.drafts', draftsWhy: 'auto.fsx.drafts.why', first: 'auto.fsx.first' }} />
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

'use client';

import { useCallback, useEffect, useId, useState } from 'react';

import type { ClipAccount, ClipsAutomationView } from '@/lib/automation/automations';
import { defaultClipsSettings, type ClipsSettings } from '@/lib/automation/settings';
import type { MessageKey } from '@/lib/messages';
import { YOUTUBE_PRIVACY } from '@/lib/publishing/options/limits';
import type { PinterestBoard } from '@/lib/publishing/options/types';
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms';
import { useT } from '@/lib/prefs';
import { CLIPS_COUNTS } from '@/lib/templates/content-repost/options';
import { STORY_GAP } from '@/lib/templates/content-repost/stories';
import { isolate } from '@/lib/text';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { ChannelIdentity, channelOptions } from '@/components/ui/ChannelIdentity';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Segmented } from '@/components/ui/Segmented';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Switch } from '@/components/ui/Switch';

import { useClipsSource } from '../clips-source';
import { factOf, readOf, type FactsAnswer } from '../publish/account-reads';
import { fromLocalInput, toLocalInput } from '../publish/draft';
import { GapField } from '../publish/gap-field';
import { ScheduleWheel } from '../publish/schedule-wheel';
import { gapMinutesOf } from '../publish/story-model';
import { Field, gapDraftOf, Note, QualityField, useTellHeard, type AutomationHeard } from './full-storyx';

/**
 * ── Full automation of clips, working (ADR-143) ──────────────────────────────
 *
 * The band's clips controls, made real as Full StoryX's were: the switch, the channel watched (a control that opens
 * the window where it is chosen, with the way to the channel's videos tab), and the window of its settings. In the
 * window: the channel, how many clips, the picture they are made from, a hook line burned on each (ADR-152), the
 * accounts they go to, a YouTube video's visibility, each Pin's board, and a timeline or drafts. On a timeline only the clips the writer wrote and found nothing sensitive in go out by
 * themselves; the rest wait as drafts on their clips' cards, which the window says. Turning it on takes the person's
 * statement once. Every word the server says comes back as it said it.
 */

type Draft = { readonly accountId: string; readonly settings: ClipsSettings; readonly rights: boolean };

const platformName = (account: ClipAccount): string => PLATFORM_REGISTRY[account.platform].name;

export function FullClipsControls({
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
  const { clipsAutomation: source } = useClipsSource();
  const [view, setView] = useState<ClipsAutomationView | null>(null);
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
  const channel = view.sources.find((candidate) => candidate.id === automation?.sourceAccountId) ?? null;
  const current: Draft = {
    accountId: automation?.sourceAccountId ?? view.sources[0]?.id ?? '',
    settings: automation?.settings ?? defaultClipsSettings(),
    rights: false,
  };
  const ready = automation?.rightsAt != null && Boolean(channel) && current.settings.destinations.length > 0;
  const toggle = (next: boolean): void => {
    if (!next) void save(current, false);
    else if (ready) void save(current, true);
    else setWindowFor('turn-on');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sub font-semibold text-ink-900">{t('lts.auto.enable')}</span>
        <div className="flex items-center gap-2.5">
          <StatusPill tone={on ? 'ok' : 'muted'}>{t(on ? 'auto.fsx.on' : 'auto.fsx.off')}</StatusPill>
          <Switch checked={on} onCheckedChange={toggle} disabled={busy || view.sources.length === 0} aria-label={t('lts.auto.enable')} />
        </div>
      </div>
      <div>
        <span className="mb-2 block text-card font-semibold text-ink-900">{t('auto.fsx.source')}</span>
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
              <span className="min-w-0 flex-1 truncate text-body text-ink-600">{view.sources.length === 0 ? t('auto.fsx.source.none') : t('auto.fsx.source.pick')}</span>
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
      <ClipsSettingsWindow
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

function ClipsSettingsWindow({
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
  view: ClipsAutomationView;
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
  // a window opened again starts from what is saved
  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);

  const set = (settings: Partial<ClipsSettings>): void => setDraft((before) => ({ ...before, settings: { ...before.settings, ...settings } }));
  const { settings } = draft;
  const publish = settings.publish;
  const firstLocal = publish.mode === 'timeline' ? toLocalInput(Date.parse(publish.firstAt)) : toLocalInput(nowMs + 3600_000);
  const chosen = view.accounts.filter((account) => settings.destinations.includes(account.id));
  const toggleAccount = (id: string, on: boolean): void =>
    set({ destinations: on ? [...settings.destinations, id] : settings.destinations.filter((other) => other !== id) });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('auto.clips.window')}
      sub={t('auto.clips.window.sub')}
      fit
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void onSave(draft, turningOn)} disabled={busy || (turningOn && !draft.rights)}>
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
        <Field title={t('auto.clips.count')}>
          <SpringSelect
            aria-label={t('auto.clips.count')}
            value={String(settings.count)}
            options={CLIPS_COUNTS.map((count) => ({ value: String(count), label: String(count) }))}
            onChange={(count) => set({ count: Number(count) })}
          />
        </Field>
        <QualityField value={settings.quality} onChange={(quality) => set({ quality })} />
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-body font-semibold text-ink-900">{t('auto.clips.hooks')}</span>
            <span className="block text-xs text-ink-600">{t('auto.clips.hooks.why')}</span>
          </span>
          <Switch checked={settings.hooks} onCheckedChange={(hooks) => set({ hooks })} aria-label={t('auto.clips.hooks')} />
        </label>
        <Field title={t('auto.clips.accounts')}>
          {view.accounts.length === 0 ? (
            <p className="text-xs text-ink-600">{t('auto.clips.accounts.none')}</p>
          ) : (
            <ul className="flex flex-col">
              {view.accounts.map((account) => (
                <li key={account.id} className="flex items-center justify-between gap-3 border-t border-ink-900/[0.06] py-2 first:border-t-0">
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <PlatformLogo id={account.platform} box="size-6 shrink-0 rounded-full ring-1 ring-ink-150" />
                    <span className="min-w-0 truncate text-body text-ink-900">
                      <bdi dir="auto">{account.name}</bdi>
                      <span className="ms-2 text-xs text-ink-600">{platformName(account)}</span>
                    </span>
                  </span>
                  <Switch checked={settings.destinations.includes(account.id)} onCheckedChange={(on) => toggleAccount(account.id, on)} aria-label={`${account.name} ${platformName(account)}`} />
                </li>
              ))}
            </ul>
          )}
          {chosen.some((account) => account.platform === 'tiktok') ? <p className="mt-2 text-xs text-ink-600">{t('auto.clips.tiktok')}</p> : null}
        </Field>
        {chosen.some((account) => account.platform === 'youtube') ? (
          <Field title={t('auto.clips.youtubePrivacy')}>
            <Segmented
              label={t('auto.clips.youtubePrivacy')}
              value={settings.youtubePrivacy}
              onChange={(youtubePrivacy) => set({ youtubePrivacy })}
              items={YOUTUBE_PRIVACY.map((privacy) => ({ key: privacy, label: t(`pub.youtube.privacy.${privacy}`) }))}
              grow
            />
          </Field>
        ) : null}
        {chosen
          .filter((account) => account.platform === 'pinterest')
          .map((account) => (
            <PinBoard key={account.id} account={account} board={settings.pinterestBoards[account.id] ?? null} onBoard={(board) => set({ pinterestBoards: { ...settings.pinterestBoards, [account.id]: board } })} />
          ))}
        <Field title={t('auto.fsx.publish')}>
          <Segmented
            label={t('auto.fsx.publish')}
            value={publish.mode}
            onChange={(mode) =>
              set({ publish: mode === 'drafts' ? { mode } : { mode, firstAt: new Date(fromLocalInput(firstLocal)).toISOString(), gapMinutes: STORY_GAP.defaultMinutes } })
            }
            items={[
              { key: 'timeline', label: t('auto.fsx.timeline') },
              { key: 'drafts', label: t('auto.clips.drafts') },
            ]}
            grow
          />
          {publish.mode === 'drafts' ? (
            <p className="mt-2 text-xs text-ink-600">{t('auto.clips.drafts.why')}</p>
          ) : (
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-xs text-ink-600">{t('auto.clips.timeline.why')}</p>
              <span id={firstId} className="text-sm font-semibold text-ink-900">
                {t('auto.clips.first')}
              </span>
              <ScheduleWheel
                local={firstLocal}
                fallback={toLocalInput(nowMs + 3600_000)}
                nowMs={nowMs}
                labelledBy={firstId}
                describedBy={firstId}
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

/** A Pinterest account's board for its Pins, read from Pinterest as the window opens; a Pin with none is left out. */
function PinBoard({ account, board, onBoard }: { account: ClipAccount; board: string | null; onBoard: (board: string) => void }) {
  const t = useT();
  const { publishing } = useClipsSource();
  const [boards, setBoards] = useState<readonly PinterestBoard[] | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);

  useEffect(() => {
    let live = true;
    const keep = (answer: FactsAnswer): void => {
      if (!live) return;
      const own = factOf(readOf(account.id, answer), 'pinterest', (facts) => facts.boards);
      if (own.status === 'ready') setBoards(own.value);
      // an answer always ends the wait: one with no board to offer says so, as one that failed says why
      else setProblem(own.status === 'failed' ? own.key : 'err.unexpected');
    };
    // no answer at all (the network, a deploy in between) reads as a platform that could not be reached
    void publishing.facts([account.id]).then(keep, () => keep(null));
    return () => {
      live = false;
    };
  }, [account.id, publishing]);

  return (
    <Field title={t('auto.clips.board', { account: isolate(account.name) })}>
      {problem ? (
        <Note words={t(problem)} tone="bad" />
      ) : !boards ? (
        <div className="skeleton h-10 rounded-in" aria-busy="true" />
      ) : boards.length === 0 ? (
        <p className="text-xs text-ink-600">{t('auto.clips.board.none')}</p>
      ) : (
        <SpringSelect
          aria-label={t('auto.clips.board', { account: isolate(account.name) })}
          value={board ?? ''}
          options={[{ value: '', label: t('auto.clips.board.pick') }, ...boards.map((candidate) => ({ value: candidate.id, label: isolate(candidate.name) }))]}
          onChange={(value) => {
            if (value) onBoard(value);
          }}
        />
      )}
      {boards && boards.length > 0 ? <p className="mt-2 text-xs text-ink-600">{t('auto.clips.board.why')}</p> : null}
    </Field>
  );
}

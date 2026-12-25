'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { RecentVideo, SourceChoice } from '@/lib/automation/automations';
import type { AutomationPublish } from '@/lib/automation/settings';
import type { Failure, Found } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { CLIPS_QUALITIES, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import { STORY_GAP } from '@/lib/templates/content-repost/stories';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';

import { fromLocalInput, toLocalInput } from '@/lib/publishing/draft';
import { GapField } from '../publish/gap-field';
import { ScheduleWheel } from '../publish/schedule-wheel';
import { gapMinutesOf, type GapDraft } from '../publish/story-model';

/**
 * What the two automations (full automation of clips, Full StoryX) share: what their controls read, save and switch
 * (`useAutomation`), and the parts their settings windows have alike.
 */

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

type Settings = { readonly destinations: readonly string[] };

/** What the controls hold of either automation: its sources, and the automation itself once there is one. */
type Held<S extends Settings> = ActivityView & {
  readonly sources: readonly SourceChoice[];
  readonly automation: {
    readonly enabled: boolean;
    readonly sourceAccountId: string | null;
    readonly settings: S | null;
    readonly rightsAt: string | null;
  } | null;
};

export type AutomationDraft<S extends Settings> = { readonly accountId: string; readonly settings: S; readonly rights: boolean };

/**
 * One automation as its controls have it: read once for the install, saved whole, and switched. The switch saves at once
 * when it has all it needs; otherwise it opens the window to turn it on.
 */
export function useAutomation<S extends Settings, V extends Held<S>>({
  installId,
  source,
  defaults,
  onHeard,
}: {
  installId: string | null;
  source: { readonly read: (installId: string) => Promise<Found<V> | Failure>; readonly save: (input: unknown) => Promise<Found<V> | Failure> };
  defaults: () => S;
  onHeard: ((heard: AutomationHeard) => void) | undefined;
}) {
  const [view, setView] = useState<V | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [windowFor, setWindowFor] = useState<'edit' | 'turn-on' | null>(null);
  const [busy, setBusy] = useState(false);
  /** how many times the person asked for the read again */
  const [asked, setAsked] = useState(0);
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
  }, [installId, source, asked]);

  const save = useCallback(
    async (draft: AutomationDraft<S>, enabled: boolean): Promise<boolean> => {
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

  const readAgain = (): void => {
    setProblem(null);
    setAsked((turn) => turn + 1);
  };

  const automation = view?.automation ?? null;
  const on = automation?.enabled ?? false;
  const channel = view?.sources.find((candidate) => candidate.id === automation?.sourceAccountId) ?? null;
  const current: AutomationDraft<S> = {
    accountId: automation?.sourceAccountId ?? view?.sources[0]?.id ?? '',
    settings: automation?.settings ?? defaults(),
    rights: false,
  };
  const ready = automation?.rightsAt != null && Boolean(channel) && current.settings.destinations.length > 0;

  const toggle = (next: boolean): void => {
    if (!next) void save(current, false);
    else if (ready) void save(current, true);
    else setWindowFor('turn-on');
  };

  return { view, problem, busy, windowFor, setWindowFor, save, readAgain, on, channel, current, toggle };
}

/** A settings window's two answers. It turns the automation on or keeps it on; only the switch turns it off. */
export function AutomationFooter({
  turningOn,
  busy,
  agreed,
  onClose,
  onSave,
}: {
  turningOn: boolean;
  busy: boolean;
  /** the person's statement, asked when the window turns the automation on */
  agreed: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="outline" onClick={onClose}>
        {t('action.cancel')}
      </Button>
      <Button onClick={onSave} disabled={busy || (turningOn && !agreed)}>
        {t(turningOn ? 'auto.fsx.saveOn' : 'auto.fsx.save')}
      </Button>
    </div>
  );
}

/** When what an automation makes goes out: on a timeline from a first time, a gap apart, or kept as drafts. */
export function PublishTime({
  publish,
  onChange,
  nowMs,
  words,
}: {
  publish: AutomationPublish;
  onChange: (publish: AutomationPublish) => void;
  /** the moment the window opened: where the wheel stands until a time is chosen */
  nowMs: number;
  words: { readonly drafts: MessageKey; readonly draftsWhy: MessageKey; readonly first: MessageKey; readonly timelineWhy?: MessageKey };
}) {
  const t = useT();
  const firstId = useSteadyId();
  const firstLocal = publish.mode === 'timeline' ? toLocalInput(Date.parse(publish.firstAt)) : toLocalInput(nowMs + 3600_000);
  return (
    <Field title={t('auto.fsx.publish')}>
      <Segmented
        label={t('auto.fsx.publish')}
        value={publish.mode}
        onChange={(mode) =>
          onChange(mode === 'drafts' ? { mode } : { mode, firstAt: new Date(fromLocalInput(firstLocal)).toISOString(), gapMinutes: STORY_GAP.defaultMinutes })
        }
        items={[
          { key: 'timeline', label: t('auto.fsx.timeline') },
          { key: 'drafts', label: t(words.drafts) },
        ]}
        grow
      />
      {publish.mode === 'drafts' ? (
        <p className="mt-2 text-xs text-ink-600">{t(words.draftsWhy)}</p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {words.timelineWhy ? <p className="text-xs text-ink-600">{t(words.timelineWhy)}</p> : null}
          <span id={firstId} className="text-sm font-semibold text-ink-900">
            {t(words.first)}
          </span>
          <ScheduleWheel
            local={firstLocal}
            fallback={toLocalInput(nowMs + 3600_000)}
            nowMs={nowMs}
            labelledBy={firstId}
            describedBy={firstId}
            onChange={(local) => onChange({ ...publish, firstAt: new Date(fromLocalInput(local)).toISOString() })}
          />
          <span className="text-sm font-semibold text-ink-900">{t('auto.fsx.gap')}</span>
          <GapField
            value={gapDraftOf(publish.gapMinutes)}
            onChange={(gap) => {
              const minutes = gapMinutesOf(gap);
              if (minutes !== null && minutes >= STORY_GAP.minMinutes) onChange({ ...publish, gapMinutes: minutes });
            }}
          />
        </div>
      )}
    </Field>
  );
}

const DAY_MINUTES = 24 * 60;

export function gapDraftOf(minutes: number): GapDraft {
  if (minutes % DAY_MINUTES === 0 && minutes / DAY_MINUTES <= STORY_GAP.daysMax) return { mode: 'days', days: minutes / DAY_MINUTES };
  return { mode: 'time', hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) };
}

/** The picture a run fetches, as a choice: the three pictures and the line that says what each costs. */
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

export function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="mb-2 block text-sm font-semibold text-ink-900">{title}</span>
      {children}
    </div>
  );
}

'use client';

import { useState } from 'react';

import { clock, duration, shortDate } from '@/lib/format';
import type { Locale, Translator } from '@/lib/i18n';
import { useLocale, useT } from '@/lib/prefs';
import { elapsedSeconds } from '@/lib/runs/processing';
import { failureOf } from '@/lib/templates/content-repost/plain-words';
import { useSteadyId } from '@/lib/steady-id';
import { isolate } from '@/lib/text';
import type { EngineConnection, RunStatus, WorkflowRun } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Segmented';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';

import { newerProgress, plainWords, runSteps, shownStatus } from './clips-model';
import { statusKey, waitsForFile } from '@/lib/runs/status';
import { CancelRun, useCancelling } from './clips-cancel';
import { ClipsDropped, ClipsSteps, RunOutcome } from './clips-run';
import { ClipsTarget } from './clips-set-up';
import { RunOrigin, RunState } from './run-origin';
import { useUploads } from '@/components/uploads/upload-provider';
import { useFileNeeded } from '@/components/uploads/use-file-needed';
import { useClipsRun } from './use-clips-run';

/**
 * ── One video's details (ADR-113, the owner's Miro board, frame 03 B) ───────
 *
 * A wide window over the module: when the video was sent, how the run stands
 * and how long it took; then two tabs, the clips it made (each to watch,
 * download and publish) and its details (its stages with how each stands, the
 * clips it left out, why it stopped). The run is read from its server while
 * the window is open and followed until it ends (`useClipsRun`). A clip's
 * player and the publish window open over this one and answer Escape alone.
 *
 * The board's "Transcript" and "Settings" tabs are not drawn: a run keeps no
 * words of its video and no settings of its own (ADR-113).
 */

type Tab = 'clips' | 'details';

/**
 * When a run was sent, as a row and its window name it: the day, and the time as a left-to-right island, joined
 * by the language's own comma. A run just started that the workspace has not read yet was sent just now.
 */
export function sentWhen(t: Translator, run: WorkflowRun | null, locale: Locale): string {
  const at = run ? (run.startedAt ?? run.syncedAt) : null;
  if (!at) return t('time.justNow');
  return t('clips.lib.when', { day: shortDate(at, locale), time: isolate(clock(at, locale)) });
}

/** What a video is called: its own title where the run kept one (ADR-114 #10), its file's name, or when it was sent. */
export function videoName(t: Translator, run: WorkflowRun | null, locale: Locale): string {
  return run?.request?.title ?? run?.request?.file?.name ?? t('clips.lib.row', { when: sentWhen(t, run, locale) });
}

export function ClipsDetails({
  runId,
  run,
  connection,
  onClose,
}: {
  runId: string;
  /** the workspace's row; null for a run just started that the workspace has not read yet */
  run: WorkflowRun | null;
  connection: EngineConnection | null;
  onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>('clips');
  const panelId = useSteadyId();
  const tabsId = useSteadyId();
  const { known, reading, again } = useClipsRun(runId, true);
  const status: RunStatus = shownStatus(known.view?.status, run?.status) ?? 'queued';
  const progress = newerProgress(known.progress, run?.progress ?? null);
  const when = sentWhen(t, run, locale);
  const title = videoName(t, run, locale);
  const channel = run?.request?.channel ?? null;
  const took = run ? elapsedSeconds({ ...run, status }, Date.parse(run.syncedAt)) : null;
  const error = known.view?.error ?? run?.error ?? null;
  const label = connection ? connection.label || ENGINE_REGISTRY[connection.engine].name : '';
  const { uploadOf, show } = useUploads();
  const cancelling = useCancelling(runId, status, known.view?.stopping);
  const current = run ? { ...run, status, progress, isStopping: cancelling.isStopping } : null;
  const needed = useFileNeeded(current);
  const word = current ? statusKey(current, uploadOf(runId)?.state) : undefined;
  const isWaitingFile = current ? waitsForFile(current, uploadOf(runId)?.state) : false;

  return (
    <Modal open onClose={onClose} title={title} width={1000} tall fit>
      <ClipsTarget connectionId={connection?.id ?? ''} label={label}>
        <div className="flex flex-col gap-4">
          {/* one row: what the window shows, and how the run went; the facts wrap under the tabs on a narrow screen */}
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
            <Segmented
              value={tab}
              onChange={setTab}
              items={[
                // a stories run's gallery holds stories (StoryX)
                { key: 'clips', label: t(run?.request?.format === 'stories' ? 'clips.detail.tab.stories' : 'clips.detail.tab.clips') },
                { key: 'details', label: t('clips.detail.tab.details') },
              ]}
              label={t('clips.detail.tabs')}
              grow={false}
              panel={{ id: panelId, tabId: (key) => `${tabsId}-${key}` }}
            />
            <dl className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
              <div className="flex items-center gap-2">
                <dt className="sr-only">{t('runs.col.status')}</dt>
                <dd>
                  <RunState status={status} word={word} />
                </dd>
              </div>
              <div className="flex items-center gap-1.5 text-ink-700">
                <Icon name="calendar" size={13} className="text-ink-500" />
                <dt className="text-ink-600">{t('clips.detail.sent')}</dt>
                <dd className="font-medium text-ink-900">{when}</dd>
              </div>
              {took !== null && status !== 'queued' && status !== 'running' ? (
                <div className="flex items-center gap-1.5 text-ink-700">
                  <Icon name="clock" size={13} className="text-ink-500" />
                  <dt className="text-ink-600">{t('clips.detail.took')}</dt>
                  <dd className="ltr-num tnum font-mono text-mono-lg text-ink-900">{duration(took)}</dd>
                </div>
              ) : null}
              {channel ? (
                <div className="flex min-w-0 items-center gap-1.5 text-ink-700">
                  <Icon name="user" size={13} className="shrink-0 text-ink-500" />
                  <dt className="sr-only">{t('clips.detail.channel')}</dt>
                  <dd dir="auto" className="min-w-0 truncate font-medium text-ink-900">
                    {channel}
                  </dd>
                </div>
              ) : null}
              <div className="flex min-w-0 items-center">
                <dt className="sr-only">{t('clips.detail.workflow')}</dt>
                <dd className="min-w-0">
                  <RunOrigin engine={connection?.engine ?? null} format={run?.request?.format ?? 'clips'} />
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {needed.state === 'yes' ? (
              <Button size="sm" variant="tonal" icon="upload" onClick={() => show(runId)}>
                {t('source.add')}
              </Button>
            ) : null}
            <CancelRun runId={runId} name={title} status={status} cancelling={cancelling} request={run?.request} />
          </div>
          {needed.state === 'unreachable' ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className="text-body text-ink-700">
                {t('upload.ask.failed')}
              </p>
              <Button size="sm" variant="ghost" icon="refresh" onClick={needed.retry}>
                {t('action.retry')}
              </Button>
            </div>
          ) : null}

          <div role="tabpanel" id={panelId} aria-labelledby={`${tabsId}-${tab}`}>
            {tab === 'clips' ? (
              <RunOutcome
                runId={runId}
                name={title}
                status={status}
                known={known}
                progress={progress}
                reading={reading}
                onAgain={again}
                onSetUp={again}
                waitingFile={isWaitingFile}
              />
            ) : (
              <div className="flex flex-col gap-4">
                <ClipsSteps steps={runSteps(status, progress, error)} label={t('clips.detail.steps')} surface="sheet" />
                {status === 'failed' ? <StoppedBecause error={error} /> : null}
                {known.view && known.view.dropped.length > 0 ? <ClipsDropped dropped={known.view.dropped} /> : null}
              </div>
            )}
          </div>
        </div>
      </ClipsTarget>
    </Modal>
  );
}

/** Why a run stopped, in plain words. */
function StoppedBecause({ error }: { error: string | null }) {
  const t = useT();
  const { word } = failureOf(error);
  return (
    <p className="flex items-start gap-1.5 text-body text-critical-ink">
      <Icon name="x-circle" size={14} className="mt-[3px] shrink-0" />
      {word ? plainWords(t, word) : t('clips.why.unexpected')}
    </p>
  );
}

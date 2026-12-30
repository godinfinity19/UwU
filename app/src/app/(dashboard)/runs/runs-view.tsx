'use client';

import { useMemo, useState } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { nowInstant } from '@/lib/now';
import { useT } from '@/lib/prefs';
import { PUBLISHING_ANCHOR } from '@/lib/publishing/processing-link';
import {
  elapsedSeconds,
  PROCESSING_FILTERS,
  PROCESSING_SORTS,
  processingCounts,
  processingRows,
  runKind,
  type ProcessingFilter,
  type ProcessingSort,
  type RunKind,
} from '@/lib/runs/processing';
import { useSteadyId } from '@/lib/steady-id';
import { failureOf } from '@/lib/templates/content-repost/plain-words';
import { LONG_TO_SHORTS_PATH } from '@/lib/templates/pages';
import { useWork } from '@/lib/use-work';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection, WorkflowRun } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { RUN_TONE } from '@/components/runs/run-tone';
import { RunTrack, shareWords, useRunMoment } from '@/components/runs/RunTrack';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Callout } from '@/components/ui/Callout';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { Segmented, type SegItem } from '@/components/ui/Segmented';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Empty } from '@/components/ui/States';
import { cn } from '@/lib/cn';

import { syncEngineRuns } from '@/app/(dashboard)/engines/actions';
import { useWorkflowViewer } from '@/app/(dashboard)/engines/use-workflow-viewer';
import { CancelRun, useCancelling } from '@/app/(dashboard)/workflows/clips-cancel';
import { clipsInstallIds, newerProgress, plainWords, shownStatus, type ClipsRead } from '@/app/(dashboard)/workflows/clips-model';
import { statusKey, waitsForFile, type SeenRun } from '@/lib/runs/status';
import { useUploads } from '@/components/uploads/upload-provider';
import { useFollowedRuns } from '@/app/(dashboard)/workflows/use-followed-runs';

import type { PublishingFeed } from './publishing-feed';
import { PublishingList } from './publishing-list';

/** The page that shows a clips run's clips, opened on that run: the workflow's own page (ADR-114). */
const CLIPS_MODULE = LONG_TO_SHORTS_PATH;

const KIND_ICON: Record<RunKind, IconName> = { clips: 'scissors', hooks: 'scissors', check: 'gauge', other: 'branch' };

/**
 * Processing (ADR-113, the owner's Miro board, frame 02): every run of the organisation as one list, the ones
 * working now first. Five counts, then a filter row (status, engine, order, a search), then open rows split by
 * hairlines: what ran and where, the stage it is in above one thin track, how long it took, its status and its
 * share. A row offers only what exists: the workflow's steps, read-only (ADR-075), a clips run's clips, and its
 * cancelling while it waits or works (ADR-248). Nothing pauses, resumes or retries a run: no engine call for it is
 * written.
 *
 * A clips run that waits or works is followed from here (`useFollowedRuns`), so a run started on the clips
 * page moves on this one too, for every role; every other run moves as its reports and syncs arrive (ADR-091).
 */
export function RunsView({ publishing = null }: { /** the organisation's publishing, read by the page on the server; `unread` where it could not be */ publishing?: PublishingFeed | 'unread' | null }) {
  const t = useT();
  const { view, stateOf, toast, retry, runsUnread, connectionsUnread } = useWorkspace();
  const [filter, setFilter] = useState<ProcessingFilter>('all');
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [sort, setSort] = useState<ProcessingSort>('updated');
  const [text, setText] = useState('');
  const [pending, start] = useWork();
  const [syncing, setSyncing] = useState<string | null>(null);
  const viewer = useWorkflowViewer();

  const { runs, installs, connections } = view.data;
  const clipsInstalls = useMemo(() => clipsInstallIds(installs), [installs]);
  const unnamed = t('runs.unnamed');
  const { uploadOf } = useUploads();

  // the clips runs that wait or work, newest first, are asked about from here (`useFollowedRuns` caps how many)
  const followed = useMemo(
    () =>
      processingRows(runs, { filter: 'all', connectionId: null, text: '', sort: 'started' })
        .filter((run) => (run.status === 'queued' || run.status === 'running') && runKind(run, clipsInstalls) === 'clips')
        .map((run) => run.id),
    [runs, clipsInstalls],
  );
  const heard = useFollowedRuns(followed);
  const noEngine = connections.length === 0 && !connectionsUnread;

  // the counts and the filters take a run whose file is not in as queued: it works on nothing yet. Each row is
  // still drawn from its own run, so its pill says what it waits for
  const listed = useMemo(
    () => runs.map((run) => (waitsForFile(asShown(run, heard.get(run.id)), uploadOf(run.id)?.state) ? { ...run, status: 'queued' as const } : run)),
    [runs, heard, uploadOf],
  );
  const own = useMemo(() => new Map(runs.map((run) => [run.id, run])), [runs]);
  const counts = useMemo(() => processingCounts(listed, installs, nowInstant()), [listed, installs]);
  const rows = useMemo(
    () => processingRows(listed, { filter, connectionId, text, sort }, unnamed).map((row) => own.get(row.id) ?? row),
    [listed, own, filter, connectionId, text, sort, unnamed],
  );

  const sync = (id: string) => {
    setSyncing(id);
    start(async () => {
      const res = await syncEngineRuns(id);
      toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
      setSyncing(null);
      retry();
    });
  };

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader
          title={t('runs.title')}
          lede={t('runs.lede')}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {view.connected.map((c) => (
                <Button key={c.id} icon="history" disabled={pending} onClick={() => sync(c.id)}>
                  {syncing === c.id ? t('action.syncing') : t('runs.syncFrom', { label: c.label || ENGINE_REGISTRY[c.engine].name })}
                </Button>
              ))}
            </div>
          }
        />
      </RevealItem>

      <DegradedNotice />

      <RevealItem>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <CountTile icon="play" label={t('runs.tile.running')} value={counts.running} />
          <CountTile icon="layers" label={t('runs.tile.queued')} value={counts.queued} />
          <CountTile icon="check" label={t('runs.tile.doneToday')} value={counts.doneToday} />
          <CountTile icon="alert" label={t('runs.tile.failedToday')} value={counts.failedToday} />
          <CountTile icon="zap" label={t('runs.tile.active')} value={counts.active} />
        </ul>
      </RevealItem>

      {/* above the runs: a clip sent from its card is looked for here first, and the window that sent it links here */}
      {publishing ? (
        <RevealItem>
          <div id={PUBLISHING_ANCHOR} className="scroll-mt-24">
            {publishing === 'unread' ? (
              <Callout icon="alert" tone="warn">
                {t('runs.publishing.unread')}
              </Callout>
            ) : (
              <PublishingList feed={publishing} />
            )}
          </div>
        </RevealItem>
      ) : null}

      <RevealItem>
        <Card flush>
          <Filters
            filter={filter}
            onFilter={setFilter}
            connections={connections}
            connectionId={connectionId}
            onConnection={setConnectionId}
            sort={sort}
            onSort={setSort}
            text={text}
            onText={setText}
            shown={rows.length}
          />
          {runsUnread && rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-ink-600">{t('state.incomplete.title')}</p>
          ) : stateOf('runs') === 'empty' ? (
            <div className="p-5">
              <Empty
                icon="history"
                headline={t('runs.none.title')}
                body={noEngine ? t('runs.none.noEngine') : t('runs.none.body')}
                action={noEngine ? { label: t('action.connectEngine'), href: '/engines' } : undefined}
              />
            </div>
          ) : rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-ink-600">{t('runs.none.match')}</p>
          ) : (
            <ul>
              {rows.map((run) => (
                <RunRow
                  key={run.id}
                  run={run}
                  kind={runKind(run, clipsInstalls)}
                  connection={connections.find((c) => c.id === run.connectionId) ?? null}
                  heard={heard.get(run.id)}
                  onSteps={(connection) => viewer.open(connection, { id: run.engineWorkflowId, name: run.workflowName ?? unnamed })}
                />
              ))}
            </ul>
          )}
        </Card>
      </RevealItem>
      {viewer.dialog}
    </RevealGroup>
  );
}

/** A run as the page shows it: what its server last said, where that is newer than the workspace's row. */
function asShown(run: WorkflowRun, heard: ClipsRead | undefined): SeenRun {
  return {
    ...run,
    status: shownStatus(heard?.view?.status, run.status) ?? run.status,
    progress: newerProgress(heard?.progress ?? null, run.progress),
    isStopping: heard?.view?.stopping,
  };
}

/** One of the five counts: a glyph, what it counts, and the figure. */
function CountTile({ icon, label, value }: { icon: IconName; label: string; value: number }) {
  return (
    <li className="surface-card flex min-h-[88px] items-center gap-3 rounded-card p-4 shadow-hair">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-ink-600">{label}</span>
        <span className="tnum mt-0.5 block text-tile font-semibold leading-tight text-ink-900">{value}</span>
      </span>
    </li>
  );
}

/** The engine filter's "every engine": a value no connection id can take (connection ids are UUIDs). */
const ALL = 'all';

/** The row of choices above the list: status, engine, order and a search. Each narrows the list in place. */
function Filters({
  filter,
  onFilter,
  connections,
  connectionId,
  onConnection,
  sort,
  onSort,
  text,
  onText,
  shown,
}: {
  filter: ProcessingFilter;
  onFilter: (next: ProcessingFilter) => void;
  connections: readonly EngineConnection[];
  connectionId: string | null;
  onConnection: (next: string | null) => void;
  sort: ProcessingSort;
  onSort: (next: ProcessingSort) => void;
  text: string;
  onText: (next: string) => void;
  shown: number;
}) {
  const t = useT();
  const engineId = useSteadyId();
  const sortId = useSteadyId();
  const items: SegItem<ProcessingFilter>[] = PROCESSING_FILTERS.map((key) => ({ key, label: key === 'all' ? t('runs.filter.all') : t(`runs.status.${key}`) }));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-ink-900/[0.07] px-5 py-3">
      <Segmented value={filter} onChange={onFilter} items={items} label={t('runs.col.status')} size="sm" grow={false} />
      {connections.length > 1 ? (
        <div className="flex items-center gap-2">
          <label htmlFor={engineId} className="whitespace-nowrap text-xs font-medium text-ink-600">
            {t('runs.engine.label')}
          </label>
          <SpringSelect
            id={engineId}
            float
            size="sm"
            className="w-auto max-w-[14rem]"
            value={connectionId ?? ALL}
            onChange={(next) => onConnection(next === ALL ? null : next)}
            options={[{ value: ALL, label: t('runs.engine.all') }, ...connections.map((c) => ({ value: c.id, label: c.label || ENGINE_REGISTRY[c.engine].name }))]}
          />
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <label htmlFor={sortId} className="whitespace-nowrap text-xs font-medium text-ink-600">
          {t('runs.sort.label')}
        </label>
        <SpringSelect<ProcessingSort>
          id={sortId}
          float
          size="sm"
          className="w-auto"
          value={sort}
          onChange={onSort}
          options={PROCESSING_SORTS.map((key) => ({ value: key, label: t(`runs.sort.${key}`) }))}
        />
      </div>
      <div className="relative min-w-[min(100%,14rem)] flex-1">
        <Icon name="search" size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-500" />
        <input
          type="search"
          value={text}
          onChange={(event) => onText(event.target.value)}
          aria-label={t('runs.search.label')}
          placeholder={t('runs.search.placeholder')}
          className={cn(inputClass, 'h-[32px] ps-8 text-sm')}
        />
      </div>
      <span className="font-mono text-mono-sm text-ink-600">{t('runs.count', { n: shown })}</span>
    </div>
  );
}

/**
 * One run: its glyph, its name and where it ran; the stage, the track and its figures; its status and share;
 * what can be opened from it. A clips run that is followed shows what its server last said when that is newer
 * than the workspace's row.
 */
function RunRow({
  run,
  kind,
  connection,
  heard,
  onSteps,
}: {
  run: WorkflowRun;
  kind: RunKind;
  connection: EngineConnection | null;
  heard: ClipsRead | undefined;
  onSteps: (connection: EngineConnection) => void;
}) {
  const t = useT();
  const said = asShown(run, heard);
  const { status, progress } = said;
  const cancelling = useCancelling(run.id, status, said.isStopping);
  const shown: SeenRun = { ...said, isStopping: cancelling.isStopping };
  const moment = useRunMoment(status, progress);
  const name = run.workflowName ?? t('runs.unnamed');
  const elapsed = elapsedSeconds(shown, moment.now);
  const error = heard?.view?.error ?? run.error;
  const { uploadOf } = useUploads();
  const upload = uploadOf(run.id)?.state;
  const word = statusKey(shown, upload);
  // the video a clips run was asked to make clips from: its own title, or its file's name
  const video = run.request?.title ?? run.request?.file?.name;

  return (
    <li data-run={run.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-ink-900/[0.06] px-5 py-3.5 first:border-t-0">
      <div className="flex min-w-0 basis-full items-center gap-3 lg:basis-[30%]">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
          <Icon name={KIND_ICON[kind]} size={18} />
        </span>
        <div className="min-w-0">
          {connection ? (
            <button
              type="button"
              data-opens="steps"
              onClick={() => onSteps(connection)}
              className="group inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-sm text-start text-body font-semibold text-ink-900 underline-offset-4 hover:underline"
            >
              {/* wraps rather than truncates: an ellipsis on an English name in a right-to-left row cuts its beginning */}
              <span dir="auto" className="min-w-0 break-words align-page">
                {name}
              </span>
              <Icon name="eye" size={13} className="shrink-0 text-ink-400 transition-colors duration-150 ease-brand group-hover:text-ink-700" />
              <span className="sr-only"> — {t('wf.view.open')}</span>
            </button>
          ) : (
            <span dir="auto" className="min-w-0 break-words text-body font-semibold text-ink-900 align-page">
              {name}
            </span>
          )}
          {/* by the video's own title where the run kept it (ADR-114 #10) */}
          {video ? (
            <p dir="auto" className="align-page mt-0.5 break-words text-xs text-ink-700">
              {video}
            </p>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {kind === 'clips' ? <Tag caps={false}>{t('runs.source.youtube')}</Tag> : null}
            {kind === 'check' ? <Tag>{t('runs.kind.check')}</Tag> : null}
            {kind === 'hooks' ? <Tag>{t('runs.kind.hooks')}</Tag> : null}
            {connection ? <Tag caps={false}>{connection.label || ENGINE_REGISTRY[connection.engine].name}</Tag> : null}
            {run.installId ? <Tag>{t('runs.ours')}</Tag> : null}
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1 basis-[16rem]">
        <RunTrack status={status} picture={moment.picture} name={name} elapsed={elapsed} waitingFile={waitsForFile(shown, upload)} />
        {status === 'failed' && error ? <RunError error={error} kind={kind} /> : null}
        {kind === 'clips' ? (
          <CancelRun runId={run.id} name={video ?? name} status={status} cancelling={cancelling} request={run.request} isListed className="-ms-2 mt-1" />
        ) : null}
      </div>

      {/* fixed widths from `lg`, so every row's status, share and action sit in one column */}
      <div className="ms-auto flex shrink-0 items-center gap-3">
        <span className="flex lg:w-40 lg:justify-end">
          <StatusPill tone={RUN_TONE[status]}>{t(word)}</StatusPill>
        </span>
        <span className="ltr-num tnum w-12 text-end font-mono text-mono-lg text-ink-700">{shareWords(status, moment.picture)}</span>
        <span className="flex lg:w-24">
          {kind === 'clips' ? (
            <ButtonLink href={`${CLIPS_MODULE}?run=${run.id}`} size="sm" variant="ghost" icon="film">
              {t('runs.row.clips')}
              <span className="sr-only"> — {name}</span>
            </ButtonLink>
          ) : null}
        </span>
      </div>
    </li>
  );
}

/** Why a run failed: a clips run's, or a burn's of its hook lines, in plain words; any other's as its engine said it. */
function RunError({ error, kind }: { error: string; kind: RunKind }) {
  const t = useT();
  if (kind === 'clips' || kind === 'hooks') {
    const { word } = failureOf(error);
    return <p className="mt-1 text-xs text-critical-ink">{word ? plainWords(t, word) : t('clips.why.unexpected')}</p>;
  }
  return <p className="ltr-num mt-1 truncate font-mono text-mono-sm text-critical-ink align-page">{error}</p>;
}

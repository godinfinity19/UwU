'use client';

import { useId, useMemo, useState } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { duration, pct } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { elapsedSeconds } from '@/lib/runs/processing';
import { useWorkspace } from '@/lib/workspace/provider';
import type { WorkflowRun } from '@/lib/workspace/types';
import { RUN_TONE } from '@/components/runs/run-tone';
import { RunTrack, useRunMoment } from '@/components/runs/RunTrack';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Figure } from '@/components/ui/Figure';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';

import { sentWhen, videoName } from '../clips-details';
import { libraryCounts, libraryTabOf, newerProgress, type ClipsRead, type LibraryTab } from '../clips-model';
import { useClipsSource } from '../clips-source';
import { useFollowedRuns } from '../use-followed-runs';

/**
 * ── History: every video of the workflow (ADR-113's library, moved here by ADR-114 #3) ──
 *
 * Three figures, then the videos as two tabs over one list of open rows: the processed ones, and the queue,
 * where a video shows its stage and track while it waits or works (`useFollowedRuns`). A video is named by its
 * own title and shown by its own picture where its run kept what it was asked (`request`); an older run kept
 * neither, and is named by when it was sent.
 */
export function History({
  library,
  tab,
  onTab,
  onOpen,
}: {
  library: readonly WorkflowRun[];
  tab: LibraryTab;
  onTab: (next: LibraryTab) => void;
  onOpen: (runId: string) => void;
}) {
  const t = useT();
  const panelId = useId();
  const tabsId = useId();
  const counts = libraryCounts(library);
  const rows = library.filter((run) => libraryTabOf(run.status) === tab);
  const queue = useMemo(() => library.filter((run) => libraryTabOf(run.status) === 'queue').map((run) => run.id), [library]);
  const heard = useFollowedRuns(queue);

  return (
    <div className="flex flex-col gap-5">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Figure icon="film" label={t('clips.stat.made')} value={String(counts.made)} />
        <Figure icon="activity" label={t('clips.stat.working')} value={String(counts.working)} />
        <Figure icon="check" label={t('clips.stat.rate')} value={counts.successRate === null ? '—' : pct(Math.round(counts.successRate * 100))} />
      </ul>

      <Card flush>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.07] px-5 py-3">
          <h2 className="text-card font-semibold">{t('clips.lib.title')}</h2>
          <Segmented
            value={tab}
            onChange={onTab}
            items={[
              { key: 'processed', label: t('clips.lib.tab.processed') },
              { key: 'queue', label: t('clips.lib.tab.queue') },
            ]}
            label={t('clips.lib.title')}
            size="sm"
            grow={false}
            panel={{ id: panelId, tabId: (key) => `${tabsId}-${key}` }}
          />
        </div>
        <div role="tabpanel" id={panelId} aria-labelledby={`${tabsId}-${tab}`} tabIndex={rows.length === 0 ? 0 : undefined}>
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-ink-600">{t(tab === 'queue' ? 'clips.lib.none.queue' : 'clips.lib.none.processed')}</p>
          ) : (
            <ul>
              {rows.map((run) => (
                <VideoRow key={run.id} run={run} heard={heard.get(run.id)} onOpen={() => onOpen(run.id)} />
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}

/**
 * One video: its picture, its title (or when it was sent), whose channel it is and which engine made it, its
 * stage and track while it waits or works, how long it took once it ended, its status, and the button that
 * opens its details.
 */
function VideoRow({ run, heard, onOpen }: { run: WorkflowRun; heard: ClipsRead | undefined; onOpen: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { view } = useWorkspace();
  const status = heard?.view?.status ?? run.status;
  const progress = newerProgress(heard?.progress ?? null, run.progress);
  const moment = useRunMoment(status, progress);
  const name = videoName(t, run, locale);
  const live = status === 'queued' || status === 'running';
  const took = live ? null : elapsedSeconds({ ...run, status }, moment.now);
  const connection = view.data.connections.find((c) => c.id === run.connectionId);
  const channel = run.request?.channel ?? null;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-ink-900/[0.06] px-5 py-3.5 first:border-t-0">
      <VideoPicture run={run} />
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p dir="auto" className="align-page text-body font-semibold text-ink-900">
          {name}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-600">
          <Tag caps={false}>{t('runs.source.youtube')}</Tag>
          {/* a stories run (StoryX) says so where its video is named: its gallery holds stories */}
          {run.request?.format === 'stories' ? <Tag caps={false}>{t('lts.mode.storyx')}</Tag> : null}
          {channel ? (
            <bdi dir="auto" className="max-w-[16rem] truncate text-ink-700">
              {channel}
            </bdi>
          ) : null}
          {/* a titled video still says when it was sent; one without a title is named by it already */}
          {run.request?.title ? <span>{sentWhen(t, run, locale)}</span> : null}
          {connection ? <Tag caps={false}>{connection.label || ENGINE_REGISTRY[connection.engine].name}</Tag> : null}
          {took !== null ? (
            <span>
              {t('runs.row.took')} <span className="ltr-num tnum font-mono text-mono-sm text-ink-700">{duration(took)}</span>
            </span>
          ) : null}
        </div>
        {live ? (
          <div className="mt-2 max-w-xl">
            <RunTrack status={status} picture={moment.picture} name={name} elapsed={elapsedSeconds({ ...run, status }, moment.now)} />
          </div>
        ) : null}
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-3">
        <StatusPill tone={RUN_TONE[status]}>{t(`runs.status.${status}`)}</StatusPill>
        <Button size="sm" icon={status === 'succeeded' ? 'play' : 'info'} onClick={onOpen}>
          {status === 'succeeded' ? t(run.request?.format === 'stories' ? 'clips.lib.viewStories' : 'clips.lib.view') : t('clips.lib.details')}
          <span className="sr-only">
            {' — '}
            <bdi>{name}</bdi>
          </span>
        </Button>
      </div>
    </li>
  );
}

const PICTURE = 'aspect-video w-16 shrink-0 rounded-md border border-ink-150 sm:w-36';

/**
 * A video's picture, read through the control plane by the run (`ClipsSource.picture`). A run that kept no
 * request has none to ask for, and one whose picture cannot be read falls back to the same quiet frame.
 */
function VideoPicture({ run }: { run: WorkflowRun }) {
  const { picture } = useClipsSource();
  const [missing, setMissing] = useState(false);
  if (!run.request || missing) {
    return (
      <span aria-hidden className={`${PICTURE} grid place-items-center bg-white/70 text-ink-500`}>
        <Icon name="film" size={22} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- reason: a picture served as it is by the clips route; `/_next/image` returns the original file on Workers
    <img
      src={picture(run.id)}
      alt=""
      width={320}
      height={180}
      loading="lazy"
      decoding="async"
      onError={() => setMissing(true)}
      className={`${PICTURE} h-auto bg-ink-50 object-cover`}
    />
  );
}

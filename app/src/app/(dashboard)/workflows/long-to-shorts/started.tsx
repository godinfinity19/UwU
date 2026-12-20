'use client';

import { motion } from 'framer-motion';
import { useEffect, useId, useMemo, useRef } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { useLocale, useT } from '@/lib/prefs';
import { elapsedSeconds } from '@/lib/runs/processing';
import { useWorkspace } from '@/lib/workspace/provider';
import type { RunStatus, WorkflowRun } from '@/lib/workspace/types';
import { YOUTUBE_TAKES } from '@/lib/templates/content-repost/sources';
import { useReduce } from '@/components/motion/reduce';
import { RUN_TONE } from '@/components/runs/run-tone';
import { RunTrack, useRunMoment } from '@/components/runs/RunTrack';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

import { videoName } from '../clips-details';
import { clipsInstallIds, clipsLibrary, newerProgress, shownStatus } from '../clips-model';
import { useFollowedRuns } from '../use-followed-runs';
import { queueAhead } from './setup-model';
import { SourcePanel } from './source-panel';

/**
 * ── A run just started (ADR-114 #11) ─────────────────────────────────────────
 *
 * The setup window turns into the run's first minutes: that it started, where
 * it stands in the queue with the videos ahead of it, and its stage and track,
 * followed from here while the window is open (`useFollowedRuns`). The run is
 * told apart from the workspace's copy of it, which arrives a moment later: a
 * run the workspace does not hold yet is the newest, and waits behind every
 * other. A run that waits for its owner's file (ADR-173) asks for it here, the first thing under the heading.
 */

/** The most videos the queue lists: the ones nearest to this one. */
const QUEUE_SHOWN = 4;

const isWorking = (status: RunStatus): boolean => status === 'queued' || status === 'running';

/** Every run the window starts is a YouTube run; it waits for its owner's file while YouTube takes one. */
const isFileAsked = YOUTUBE_TAKES === 'owner-file';

export function Started({ runId, count }: { runId: string; count: number }) {
  const t = useT();
  const locale = useLocale();
  const { view } = useWorkspace();
  const heading = useRef<HTMLHeadingElement | null>(null);
  const fileHeading = useId();
  const followed = useMemo(() => [runId], [runId]);
  const heard = useFollowedRuns(followed).get(runId);
  const installIds = useMemo(() => clipsInstallIds(view.data.installs), [view.data.installs]);
  const library = useMemo(() => clipsLibrary(view.data.runs, installIds), [view.data.runs, installIds]);
  const run = library.find((candidate) => candidate.id === runId) ?? null;
  const status: RunStatus = shownStatus(heard?.view?.status, run?.status) ?? 'queued';
  const progress = newerProgress(heard?.progress ?? null, run?.progress ?? null);
  const moment = useRunMoment(status, progress);
  const ahead = queueAhead(library, runId).length;
  const name = run?.request?.title ?? t('runsetup.started.video');

  // the window's words changed under the person: the new heading takes the focus, and is read out
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const place = status === 'running' ? t('runsetup.started.working') : ahead === 0 ? t('runsetup.started.next') : t('runsetup.started.ahead', { n: ahead });

  return (
    <div className="flex flex-col items-center gap-5 py-2 text-center">
      <StartedMark count={count} />
      <div>
        <h3 ref={heading} tabIndex={-1} className="text-tile font-semibold text-ink-900 outline-none">
          {t('runsetup.started.title')}
        </h3>
        <p className="mx-auto mt-1.5 max-w-prose text-body text-ink-700">{t(isFileAsked ? 'runsetup.started.body.file' : 'runsetup.started.body')}</p>
      </div>

      <div className="w-full max-w-xl text-start">
        {isFileAsked ? (
          <section aria-labelledby={fileHeading} className="glass-tile mb-3 rounded-in p-4">
            <h4 id={fileHeading} className="mb-2 text-body font-semibold text-ink-900">
              {t('runsetup.review.file')}
            </h4>
            <SourcePanel runId={runId} />
          </section>
        ) : null}
        <div className="glass-tile rounded-in p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p dir="auto" className="align-page min-w-0 flex-1 truncate text-body font-semibold text-ink-900">
              {name}
            </p>
            <StatusPill tone={RUN_TONE[status]}>{t(`runs.status.${status}`)}</StatusPill>
          </div>
          {isWorking(status) ? (
            <>
              <p role="status" className="mt-1 text-xs text-ink-700">
                {place}
              </p>
              <div className="mt-3">
                <RunTrack status={status} picture={moment.picture} name={name} elapsed={run ? elapsedSeconds({ ...run, status }, moment.now) : null} />
              </div>
            </>
          ) : null}
        </div>
        {isWorking(status) ? <Queue library={library} runId={runId} status={status} mine={name} locale={locale} /> : null}
      </div>
    </div>
  );
}

/**
 * The queue around this run: the videos that wait or work, oldest first, this one marked. Only the ones nearest
 * to it are listed, each with its true place.
 */
function Queue({
  library,
  runId,
  status,
  mine,
  locale,
}: {
  library: readonly WorkflowRun[];
  runId: string;
  status: RunStatus;
  mine: string;
  locale: ReturnType<typeof useLocale>;
}) {
  const t = useT();
  const before = queueAhead(library, runId);
  if (before.length === 0) return null;
  const rows = [
    ...before.map((run, i) => ({ id: run.id, place: i + 1, name: videoName(t, run, locale), status: run.status, isMine: false })),
    { id: runId, place: before.length + 1, name: mine, status, isMine: true },
  ];
  const shown = rows.slice(-QUEUE_SHOWN);

  return (
    <ol aria-label={t('clips.lib.tab.queue')} className="mt-3 flex flex-col gap-1.5">
      {shown.map((row) => (
        <li
          key={row.id}
          aria-current={row.isMine ? 'true' : undefined}
          className={cn('relative flex items-center gap-3 overflow-hidden rounded-in px-3 py-2', row.isMine ? 'bg-white shadow-hair' : 'bg-white/45')}
        >
          {row.isMine ? <span aria-hidden className="bg-brand-mark absolute inset-y-0 start-0 w-[3px]" /> : null}
          <span className="tnum w-5 shrink-0 text-center font-mono text-mono-sm text-ink-600">{row.place}</span>
          <span dir="auto" className={cn('align-page min-w-0 flex-1 truncate text-sm', row.isMine ? 'font-semibold text-ink-900' : 'text-ink-700')}>
            {row.name}
          </span>
          <StatusPill tone={RUN_TONE[row.status]}>{t(`runs.status.${row.status}`)}</StatusPill>
        </li>
      ))}
    </ol>
  );
}

/**
 * The mark of a start: as many clip frames as the run was asked for, rising into a fan, and a check drawn over
 * them. It plays once; under reduced motion it is drawn as it ends.
 */
function StartedMark({ count }: { count: number }) {
  const reduce = useReduce();
  const middle = (count - 1) / 2;
  return (
    <div aria-hidden className="relative flex h-[96px] items-end justify-center">
      {Array.from({ length: count }, (_, i) => {
        const lean = i - middle;
        return (
          <motion.span
            key={i}
            style={{ rotate: lean * 7, marginInline: -3 }}
            initial={reduce ? false : { opacity: 0, y: 18, scale: 0.9 }}
            animate={{ opacity: 1, y: Math.abs(lean) * 5, scale: 1 }}
            transition={{ ...T.enter, delay: 0.08 * i }}
            className="relative block h-[70px] w-[40px] origin-bottom rounded-md border border-ink-150 bg-white shadow-hair"
          >
            <span className="absolute inset-x-[7px] bottom-[16px] h-[4px] rounded-full bg-brand-500" />
            <span className="absolute inset-x-[11px] bottom-[8px] h-[4px] rounded-full bg-ink-200" />
          </motion.span>
        );
      })}
      <motion.span
        initial={reduce ? false : { scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ ...T.enter, delay: 0.08 * count + 0.12 }}
        className="bg-brand-mark absolute -bottom-2 grid h-10 w-10 place-items-center rounded-full text-ink-900 shadow-card ring-4 ring-white"
      >
        <Icon name="check" size={18} strokeWidth={2.5} />
      </motion.span>
    </div>
  );
}

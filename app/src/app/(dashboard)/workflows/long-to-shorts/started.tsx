'use client';

import { motion } from 'framer-motion';
import { useEffect, useMemo, useRef } from 'react';

import { cn } from '@/lib/cn';
import { fileSize } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { T } from '@/lib/motion';
import { useLocale, useT } from '@/lib/prefs';
import { elapsedSeconds } from '@/lib/runs/processing';
import { useWorkspace } from '@/lib/workspace/provider';
import type { RunStatus, WorkflowRun } from '@/lib/workspace/types';
import { useReduce } from '@/components/motion/reduce';
import { RUN_TONE } from '@/components/runs/run-tone';
import { RunTrack, useRunMoment } from '@/components/runs/RunTrack';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

import { CancelRun } from '../clips-cancel';
import { videoName } from '../clips-details';
import { clipsInstallIds, clipsLibrary, newerProgress, shownStatus } from '../clips-model';
import { statusKey, waitsForFile } from '@/lib/runs/status';
import { sentShare, type Upload } from '@/lib/uploads/upload-model';
import { useUploads } from '@/components/uploads/upload-provider';
import { useFileNeeded, type FileNeeded } from '@/components/uploads/use-file-needed';
import { useFollowedRuns } from '../use-followed-runs';
import { queueAhead } from './setup-model';

/**
 * ── A run just started (ADR-114 #11) ─────────────────────────────────────────
 *
 * The run's first minutes, in the last screen (`last-screen.tsx`): that it started,
 * where it stands in the queue with the videos ahead of it, and its stage and track,
 * followed from here while the window is open (`useFollowedRuns`). The run is
 * told apart from the workspace's copy of it, which arrives a moment later: a
 * run the workspace does not hold yet is the newest, and waits behind every
 * other.
 *
 * A run made from its owner's file (ADR-173) is one thing at a time (`phaseOf`):
 * the file on its way, its upload stopped, the file still needed, the run going,
 * or the run cancelled. Nothing says processing before the file is in, and a run whose file is
 * in, or that needs none, is never asked for one.
 */

/** The most videos the queue lists: the ones nearest to this one. */
const QUEUE_SHOWN = 4;

const isWorking = (status: RunStatus): boolean => status === 'queued' || status === 'running';

/** What the screen is about. */
type Phase = 'sending' | 'stopped' | 'needsFile' | 'asking' | 'unreachable' | 'going' | 'cancelled';

function phaseOf(status: RunStatus, upload: Upload | undefined, needed: FileNeeded['state'], isLoaded: boolean): Phase {
  // the upload it stopped is still known to the page, and is no longer wanted
  if (status === 'cancelled') return 'cancelled';
  if (upload?.state === 'sending') return 'sending';
  if (upload?.state === 'stopped') return 'stopped';
  if (needed === 'yes') return 'needsFile';
  if (needed === 'unreachable') return 'unreachable';
  // a run not read yet: what it needs is not known yet
  if (needed === 'asking' || (!isLoaded && !upload)) return 'asking';
  return 'going';
}

export function Started({ runId, count }: { runId: string; count: number }) {
  const t = useT();
  const locale = useLocale();
  const { view } = useWorkspace();
  const heading = useRef<HTMLHeadingElement | null>(null);
  const followed = useMemo(() => [runId], [runId]);
  const heard = useFollowedRuns(followed).get(runId);
  const installIds = useMemo(() => clipsInstallIds(view.data.installs), [view.data.installs]);
  const library = useMemo(() => clipsLibrary(view.data.runs, installIds), [view.data.runs, installIds]);
  const run = library.find((candidate) => candidate.id === runId) ?? null;
  const status: RunStatus = shownStatus(heard?.view?.status, run?.status) ?? 'queued';
  const progress = newerProgress(heard?.progress ?? null, run?.progress ?? null);
  const moment = useRunMoment(status, progress);
  const ahead = queueAhead(library, runId).length;
  const name = run?.request?.title ?? run?.request?.file?.name ?? t('runsetup.started.video');

  const { uploadOf } = useUploads();
  const upload = uploadOf(runId);
  // the run as this window sees it: its server's status and progress, which are fresher than the workspace's
  const seen = run ? { ...run, status, progress } : null;
  const needed = useFileNeeded(seen);
  const phase = phaseOf(status, upload, needed.state, run !== null);
  const word: MessageKey = seen ? statusKey(seen, upload?.state) : `runs.status.${status}`;

  // the window's words changed under the person: the new heading takes the focus, and is read out
  useEffect(() => {
    heading.current?.focus();
  }, []);

  // a control that left with its state took the focus with it: back to the heading
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, [phase]);

  const place = status === 'running' ? t('runsetup.started.working') : ahead === 0 ? t('runsetup.started.next') : t('runsetup.started.ahead', { n: ahead });
  const isUnknown = phase === 'asking' || phase === 'unreachable';

  return (
    <div className="flex flex-col items-center gap-5 py-2 text-center">
      <StartedMark count={count} isGoing={phase === 'going'} />
      <div>
        <h3 ref={heading} tabIndex={-1} dir="auto" className="text-tile font-semibold text-ink-900 outline-none">
          {isUnknown ? name : t(TITLE[phase])}
        </h3>
        <Words phase={phase} stop={upload?.stop ?? null} />
        {phase === 'unreachable' ? (
          <Button variant="ghost" size="sm" icon="refresh" className="mt-3" onClick={needed.retry}>
            {t('action.retry')}
          </Button>
        ) : null}
      </div>

      {isUnknown ? null : (
        <div className="w-full max-w-xl text-start">
          <div className="glass-tile rounded-in p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p dir="auto" className="align-page min-w-0 flex-1 truncate text-body font-semibold text-ink-900">
                {name}
              </p>
              <StatusPill tone={RUN_TONE[status]}>{t(word)}</StatusPill>
            </div>
            {phase === 'sending' && upload ? <Sending upload={upload} /> : null}
            {phase === 'stopped' || phase === 'needsFile' ? <FileControls runId={runId} upload={upload} expectedBytes={run?.request?.file?.sizeBytes} /> : null}
            {phase === 'going' && isWorking(status) ? (
              <>
                <p role="status" className="mt-1 text-xs text-ink-700">
                  {place}
                </p>
                <div className="mt-3">
                  <RunTrack
                    status={status}
                    picture={moment.picture}
                    name={name}
                    elapsed={run ? elapsedSeconds({ ...run, status }, moment.now) : null}
                    waitingFile={seen ? waitsForFile(seen, upload?.state) : false}
                  />
                </div>
              </>
            ) : null}
            <div className="mt-2 flex justify-end empty:hidden">
              <CancelRun runId={runId} name={name} status={status} stopping={heard?.view?.stopping} request={run?.request} />
            </div>
          </div>
          {phase === 'going' && isWorking(status) ? <Queue library={library} locale={locale} mine={{ id: runId, name, status, word }} /> : null}
        </div>
      )}
    </div>
  );
}

const TITLE = {
  sending: 'upload.title.sending',
  stopped: 'upload.title.stopped',
  needsFile: 'upload.title.needsFile',
  going: 'runsetup.started.title',
  cancelled: 'runsetup.cancelled.title',
} as const satisfies Record<Exclude<Phase, 'asking' | 'unreachable'>, MessageKey>;

const BODY = {
  sending: 'upload.body.sending',
  asking: 'clips.run.reading',
  unreachable: 'upload.ask.failed',
  going: 'runsetup.started.body',
  cancelled: 'clips.run.cancelled',
} as const satisfies Record<Exclude<Phase, 'stopped' | 'needsFile'>, MessageKey>;

/** The sentence under the heading: what is happening, or why the upload stopped. */
function Words({ phase, stop }: { phase: Phase; stop: Upload['stop'] }) {
  const t = useT();
  if (phase === 'needsFile') return null;
  if (phase === 'stopped') {
    // the person's own stop is no failure: said plainly, not as an alarm
    if (!stop || stop === 'stopped') {
      return (
        <p role="status" className="mx-auto mt-1.5 max-w-prose text-body text-ink-700">
          {t('source.why.stopped')}
        </p>
      );
    }
    return (
      <p role="alert" className="mx-auto mt-1.5 max-w-prose rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
        {t(`source.why.${stop}`)}
      </p>
    );
  }
  return (
    <p role="status" className="mx-auto mt-1.5 max-w-prose text-body text-ink-700">
      {t(BODY[phase])}
    </p>
  );
}

/** How much of the file is in, and the way to stop it. */
function Sending({ upload }: { upload: Upload }) {
  const t = useT();
  const locale = useLocale();
  const { stop } = useUploads();
  const share = sentShare(upload);
  return (
    <div className="mt-3 flex flex-col gap-2">
      <div
        role="progressbar"
        aria-label={t('upload.title.sending')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share}
        className="h-1.5 overflow-hidden rounded-full bg-ink-900/10"
      >
        <span className="bg-brand-mark block h-full rounded-full transition-[width] motion-reduce:transition-none" style={{ width: `${share}%` }} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="tnum text-xs text-ink-700">{t('source.sending', { sent: fileSize(upload.received, locale), total: fileSize(upload.sizeBytes, locale) })}</p>
        <button type="button" onClick={() => stop(upload.runId)} className="rounded-sm text-xs font-medium text-brand-700 hover:underline">
          {t('source.stop')}
        </button>
      </div>
    </div>
  );
}

/**
 * The file's own control: "Go on" while this tab holds the file, the picker otherwise, and always after a file that was
 * another one, which going on would only send again.
 */
function FileControls({ runId, upload, expectedBytes }: { runId: string; upload: Upload | undefined; expectedBytes: number | undefined }) {
  const t = useT();
  const { start, resume, holds } = useUploads();
  if (upload && upload.stop !== 'other-file' && holds(runId)) {
    return (
      <Button variant="tonal" size="sm" icon="upload" className="mt-3" onClick={() => resume(runId)}>
        {t('upload.goOn')}
      </Button>
    );
  }
  return (
    // the picker wears the window's paper capsule (as the cover's does): the input lies over its own words
    <label className="relative mt-3 inline-flex h-[38px] w-fit cursor-pointer items-center gap-2 rounded-full border border-ink-200 bg-white px-5 text-body font-medium text-ink-800 transition-colors duration-150 ease-brand hover:border-ink-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40">
      <input
        type="file"
        accept="video/*"
        className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          // the same file chosen twice still answers
          event.target.value = '';
          if (chosen) start(runId, chosen, expectedBytes);
        }}
      />
      <Icon name="upload" size={15} />
      {t(upload ? 'source.again' : 'source.add')}
    </label>
  );
}

/**
 * The queue around this run: the videos that wait or work, oldest first, this one marked. Only the ones nearest
 * to it are listed, each with its true place.
 */
function Queue({
  library,
  mine,
  locale,
}: {
  library: readonly WorkflowRun[];
  mine: { readonly id: string; readonly name: string; readonly status: RunStatus; readonly word: MessageKey };
  locale: ReturnType<typeof useLocale>;
}) {
  const t = useT();
  const { uploadOf } = useUploads();
  const before = queueAhead(library, mine.id);
  if (before.length === 0) return null;
  const rows = [
    ...before.map((run, i) => ({ id: run.id, place: i + 1, name: videoName(t, run, locale), status: run.status, word: statusKey(run, uploadOf(run.id)?.state), isMine: false })),
    { ...mine, place: before.length + 1, isMine: true },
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
          <StatusPill tone={RUN_TONE[row.status]}>{t(row.word)}</StatusPill>
        </li>
      ))}
    </ol>
  );
}

/**
 * The mark of a start: as many clip frames as the run was asked for, rising into a fan, and a check drawn over
 * them once the run goes: never over an upload on its way or stopped, or a file still missing. Each plays once; under
 * reduced motion it is drawn as it ends.
 */
function StartedMark({ count, isGoing }: { count: number; isGoing: boolean }) {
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
      {isGoing ? (
        <motion.span
          data-mark="going"
          initial={reduce ? false : { scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...T.enter, delay: 0.08 * count + 0.12 }}
          className="bg-brand-mark absolute -bottom-2 grid h-10 w-10 place-items-center rounded-full text-ink-900 shadow-card ring-4 ring-white"
        >
          <Icon name="check" size={18} strokeWidth={2.5} />
        </motion.span>
      ) : null}
    </div>
  );
}

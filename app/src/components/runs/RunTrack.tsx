'use client';

import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { duration, pct } from '@/lib/format';
import { nowInstant, runningNow } from '@/lib/now';
import { usePrefs, useT } from '@/lib/prefs';
import { drawProgress, type ProgressPicture, type RunProgress } from '@/lib/progress/model';
import { stageName, timeLeft } from '@/lib/progress/words';
import type { RunStatus } from '@/lib/workspace/types';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * ── A run in a row of the Processing page (ADR-113, frame 02's row anatomy) ──
 *
 * Above the track, the stage the run is in; the track itself, one long thin
 * line; under it, how long the run has taken, how long is left when its stages
 * say so, and which stage of how many. The share is drawn by `drawProgress`
 * (ADR-098), so the line moves between two reports at the pace the stage has
 * kept and stops when reports stop. A run that works without reporting stages
 * gets the sweeping track: honest about not knowing how far it is.
 */

/** How often a run that waits or works is drawn again; the spring carries the fill between two drawings. */
const REDRAW_MS = 1_000;
/** Soft and over-damped, as the progress bar's: a new target in about a second, never passed. */
const FOLLOW = { stiffness: 40, damping: 18, restDelta: 0.0005 } as const;
const SEPARATOR = ' · ';

export type RunMoment = {
  /** the control plane's clock as the page heard it, for how long the run has taken */
  readonly now: number;
  /** its progress at that moment, or null when it reports none */
  readonly picture: ProgressPicture | null;
};

const isLive = (status: RunStatus): boolean => status === 'queued' || status === 'running';

/**
 * A run now: the clock and the picture of its progress, drawn again every second while it waits or works. The
 * first drawing is at the server's instant, so the markup and the browser's first paint agree; a share once
 * shown is never drawn lower.
 */
export function useRunMoment(status: RunStatus, progress: RunProgress | null): RunMoment {
  const live = isLive(status);
  const [moment, setMoment] = useState<RunMoment>(() => {
    const now = nowInstant().getTime();
    return { now, picture: progress ? drawProgress(progress, now) : null };
  });
  useEffect(() => {
    const redraw = (): void =>
      setMoment((shown) => {
        const now = live ? runningNow() : shown.now;
        const next = progress ? drawProgress(progress, now) : null;
        const kept = live && next !== null && shown.picture !== null && next.share < shown.picture.share;
        return { now, picture: kept && next && shown.picture ? { ...next, share: shown.picture.share } : next };
      });
    redraw();
    if (!live) return undefined;
    const timer = setInterval(redraw, REDRAW_MS);
    return () => clearInterval(timer);
  }, [progress, live]);
  return moment;
}

/** The share as the row's figure: known while the run reports, whole once it succeeded, a dash otherwise. */
export function shareWords(status: RunStatus, picture: ProgressPicture | null): string {
  if (status === 'succeeded') return pct(100);
  if (picture && status !== 'cancelled') return pct(Math.floor(picture.share * 100));
  return '—';
}

type StageLine = { readonly icon: IconName; readonly words: string; readonly tone: 'quiet' | 'bad' | 'ok'; readonly spins?: boolean };

/** What the line above the track says, and the glyph beside it. */
function stageLine(t: ReturnType<typeof useT>, status: RunStatus, picture: ProgressPicture | null, waitingFile: boolean): StageLine {
  // no stage and no spinner: nothing is being made until the file is in
  if (waitingFile && isLive(status)) return { icon: 'clock', words: t('runs.progress.waitingFile'), tone: 'quiet' };
  switch (status) {
    case 'queued':
      return { icon: 'clock', words: t('runs.progress.queued'), tone: 'quiet' };
    case 'running':
      return picture
        ? { icon: 'spinner', words: stageName(t, picture.stage) ?? t('runs.status.running'), tone: 'quiet', spins: true }
        : { icon: 'spinner', words: t('runs.row.working'), tone: 'quiet', spins: true };
    case 'succeeded':
      return { icon: 'check-circle', words: t('runs.row.done'), tone: 'ok' };
    case 'failed':
      return { icon: 'x-circle', words: (picture && stageName(t, picture.stage)) ?? t('runs.row.stopped'), tone: 'bad' };
    case 'cancelled':
      return { icon: 'minus', words: t('runs.row.cancelled'), tone: 'quiet' };
  }
}

/** The figures under the track: how long, how long is left, which stage. Empty parts are left out. */
function metaWords(t: ReturnType<typeof useT>, status: RunStatus, picture: ProgressPicture | null): string[] {
  if (!picture) return [];
  if (status === 'failed') {
    return picture.position > 0 ? [t('runs.progress.stopped', { n: picture.position, of: picture.count })] : [];
  }
  if (!isLive(status) || picture.phase === 'queued') return [];
  const left = picture.phase === 'quiet' ? t('runs.progress.quiet') : timeLeft(t, picture.secondsLeft);
  const where = picture.position > 0 ? t('runs.progress.stage', { n: picture.position, of: picture.count }) : null;
  return [left, where].filter((part): part is string => part !== null);
}

/**
 * The stage, the track and the figures of one run. `name` is the run's own name, as it is: the track's
 * accessible name. `elapsed` is how long it has taken, in seconds, when that can be told. `waitingFile` says the
 * run waits for its video's file, so its line says that and nothing about stages or time left.
 */
export function RunTrack({
  status,
  picture,
  name,
  elapsed,
  waitingFile = false,
}: {
  status: RunStatus;
  picture: ProgressPicture | null;
  name: string;
  elapsed: number | null;
  waitingFile?: boolean;
}) {
  const t = useT();
  const line = stageLine(t, status, picture, waitingFile);
  const meta = waitingFile ? [] : metaWords(t, status, picture);
  return (
    <div className="min-w-0">
      <p className={cn('flex min-w-0 items-center gap-1.5 text-sm font-medium', line.tone === 'bad' ? 'text-critical-ink' : line.tone === 'ok' ? 'text-success-ink' : 'text-ink-800')}>
        <Icon name={line.icon} size={13} className={cn('shrink-0', line.spins && 'animate-spin')} />
        <span className="min-w-0 truncate">{line.words}</span>
      </p>
      <Track status={status} picture={picture} name={name} />
      {/* One line, so a long one wraps word by word; the times are left-to-right islands in an Arabic row. */}
      <p className="mt-1 text-xs text-ink-600">
        {elapsed !== null ? (
          <>
            {t(isLive(status) ? 'runs.row.elapsed' : 'runs.row.took')}{' '}
            <span className="ltr-num tnum font-mono text-mono-sm text-ink-700">{duration(elapsed)}</span>
          </>
        ) : null}
        {meta.length > 0 ? (
          <>
            {elapsed !== null ? SEPARATOR : null}
            {meta.join(SEPARATOR)}
          </>
        ) : null}
      </p>
    </div>
  );
}

/**
 * One thin track. While a run waits or works it is a progress bar: its share when its stages are known, the
 * sweep when they are not. Once it ended it is a picture of how far it got, and the row's status says the rest.
 */
function Track({ status, picture, name }: { status: RunStatus; picture: ProgressPicture | null; name: string }) {
  const { dir } = usePrefs();
  const reduce = useReduce();
  const share = status === 'succeeded' ? 1 : status === 'cancelled' ? 0 : (picture?.share ?? 0);
  const target = useMotionValue(share);
  useEffect(() => {
    target.set(share);
  }, [share, target]);
  const followed = useSpring(target, FOLLOW);
  const away = dir === 'rtl' ? 100 : -100;
  const x = useTransform(reduce ? target : followed, (value) => `${(1 - value) * away}%`);

  const track = 'mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-900/10';
  if (status === 'running' && !picture) {
    return (
      // a progress bar with no value is one that cannot tell how far it is
      <div role="progressbar" aria-label={name} className={track}>
        <div className="track-sweep bg-brand-mark h-full rounded-full" />
      </div>
    );
  }
  const fill = status === 'failed' ? 'bg-critical-ink' : 'bg-brand-mark';
  const percent = Math.floor(share * 100);
  if (!isLive(status)) {
    return (
      <div aria-hidden className={track}>
        <div className={cn('h-full w-full rounded-full', fill)} style={{ transform: `translateX(${(1 - share) * away}%)` }} />
      </div>
    );
  }
  return (
    <div role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className={track}>
      <motion.div className={cn('h-full w-full rounded-full', fill)} style={{ x }} />
    </div>
  );
}

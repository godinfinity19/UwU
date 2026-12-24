'use client';

import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { useEffect, useState } from 'react';

import { pct } from '@/lib/format';
import { runningNow } from '@/lib/now';
import { usePrefs, useT } from '@/lib/prefs';
import { drawProgress, type ProgressPicture, type RunProgress } from '@/lib/progress/model';
import { progressWords, stoppedWords } from '@/lib/progress/words';
import { useReduce } from '@/components/motion/reduce';

/** How often the picture is drawn again; the spring carries the bar between two drawings. */
const REDRAW_MS = 1_000;

/** Soft and over-damped: the fill reaches a new target in about a second and never passes it. */
const FOLLOW = { stiffness: 40, damping: 18, restDelta: 0.0005 } as const;

const SEPARATOR = ' · ';

/**
 * The picture of a run now, drawn again every second and never behind one this
 * page has already shown. The first drawing is the report itself, at the moment
 * it arrived, so the server's markup and the browser's first paint agree; the
 * clock is read only after that.
 */
function useProgressPicture(progress: RunProgress, clock: () => number): ProgressPicture {
  const [picture, setPicture] = useState(() => drawProgress(progress, Date.parse(progress.receivedAt)));
  useEffect(() => {
    const redraw = (): void =>
      setPicture((shown) => {
        const next = drawProgress(progress, clock());
        return next.share < shown.share ? { ...next, share: shown.share } : next;
      });
    redraw();
    const timer = setInterval(redraw, REDRAW_MS);
    return () => clearInterval(timer);
  }, [progress, clock]);
  return picture;
}

/**
 * How far a run is (ADR-098): a bar, the share as a number, and one line that
 * says where the run is, what it is doing and how long is left.
 *
 * The bar moves between reports at the pace the running stage has kept, and
 * stops when reports stop; all of that is `drawProgress`. This component only
 * draws: it redraws once a second and lets a spring carry the fill, so the
 * movement is continuous without a frame loop. The fill is the whole track slid
 * in from the side reading starts on, which keeps its leading end round and
 * costs no layout. Under reduced motion the fill steps instead of gliding.
 *
 * `clock` is the control plane's clock as the page heard it; the preview passes
 * its own to hold a state still. `waitingFile` says the run waits for its
 * video's file, so the line says that and not that it waits for its turn.
 */
export function RunProgressBar({
  progress,
  name,
  clock = runningNow,
  waitingFile = false,
}: {
  progress: RunProgress;
  name: string;
  clock?: () => number;
  waitingFile?: boolean;
}) {
  const t = useT();
  const { dir } = usePrefs();
  const reduce = useReduce();
  const picture = useProgressPicture(progress, clock);

  const target = useMotionValue(picture.share);
  useEffect(() => {
    target.set(picture.share);
  }, [picture.share, target]);
  const followed = useSpring(target, FOLLOW);
  const away = dir === 'rtl' ? 100 : -100;
  const x = useTransform(reduce ? target : followed, (share) => `${(1 - share) * away}%`);

  const percent = pct(Math.floor(picture.share * 100));
  const words = waitingFile ? [t('runs.progress.waitingFile')] : progressWords(t, picture);
  return (
    <div className="mt-2 max-w-md">
      <div
        role="progressbar"
        // the run's own name, as it is: a name handed to the translator as a parameter is read as a message key when it matches one
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(picture.share * 100)}
        aria-valuetext={[percent, ...words].join(', ')}
        className="h-1 overflow-hidden rounded-full bg-ink-900/10"
      >
        <motion.div className="h-full w-full rounded-full bg-brand-mark" style={{ x }} />
      </div>
      {/* One sentence, so a long line wraps word by word under the bar instead of dropping whole beneath the number.
          The gap is on the words: the number is a left-to-right island, and a logical margin on it would follow its
          own direction, which puts the gap on the wrong side in Arabic. */}
      <p className="mt-1 text-xs text-ink-600">
        <span className="ltr-num tnum font-mono text-mono-sm font-medium text-ink-800">{percent}</span>
        <span className="ms-2">{words.join(SEPARATOR)}</span>
      </p>
    </div>
  );
}

/** Where a failed run stopped, from the last progress it reported; nothing when it reported none. */
export function RunStoppedAt({ progress }: { progress: RunProgress }) {
  const t = useT();
  const words = stoppedWords(t, drawProgress(progress, Date.parse(progress.receivedAt)));
  if (words.length === 0) return null;
  return <p className="mt-1 text-xs text-ink-600">{words.join(SEPARATOR)}</p>;
}

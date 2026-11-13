'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { runningNow } from '@/lib/now';

import { hear, isEnded, UNREAD, type ClipsRead } from './clips-model';
import { followClipsRun, type ClipsPoll } from './clips-poll';
import { useClipsSource } from './clips-source';

export type ClipsRunControls = {
  readonly known: ClipsRead;
  /** a read is under way */
  readonly reading: boolean;
  /** read again now, after a read that failed */
  readonly again: () => void;
};

/**
 * One run of clips while it is open: read at once, then followed every few
 * seconds until it ends (`followClipsRun`), and still known when it is closed
 * and opened again. Closing it, leaving the page or hiding the tab stops the
 * reads; a run that has ended is not read again.
 */
export function useClipsRun(runId: string, open: boolean): ClipsRunControls {
  const { read } = useClipsSource();
  const [known, setKnown] = useState<ClipsRead>(UNREAD);
  const [reading, setReading] = useState(false);
  const poll = useRef<ClipsPoll | null>(null);
  const ended = useRef(false);

  useEffect(() => {
    if (!open || ended.current) return;
    const follow = followClipsRun({
      read: () => read(runId),
      began: () => setReading(true),
      heard: (answer) => {
        // the control plane's clock as this page heard it: what a report's time of receipt is measured on (ADR-098)
        const heardAt = new Date(runningNow()).toISOString();
        if (answer.ok && isEnded(answer.value.status)) ended.current = true;
        setReading(false);
        setKnown((previous) => hear(previous, answer, heardAt));
      },
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (timer) => window.clearTimeout(timer),
      isVisible: () => document.visibilityState === 'visible',
    });
    poll.current = follow;
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') follow.shown();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      follow.stop();
      poll.current = null;
      setReading(false);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, runId, read]);

  const again = useCallback(() => poll.current?.again(), []);
  return { known, reading, again };
}

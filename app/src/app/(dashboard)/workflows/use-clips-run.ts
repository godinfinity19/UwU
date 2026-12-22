'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { runningNow } from '@/lib/now';

import { hear, isEnded, UNREAD, type ClipsRead } from './clips-model';
import { useClipsSource } from './clips-source';
import { followInBrowser } from './follow-in-browser';
import type { ReadsFollow } from './follow-reads';

export type ClipsRunControls = {
  readonly known: ClipsRead;
  /** a read is under way */
  readonly reading: boolean;
  /** read again now, after a read that failed */
  readonly again: () => void;
};

/**
 * One run of clips while it is open: read at once, then followed every few seconds until it ends
 * (`followClipsRun`), and still known when it is closed and opened again. A read that fails is read again by itself,
 * sooner when the page is seen again or the network returns (ADR-169). Closing it, leaving the page or hiding the tab
 * stops the reads; a run that has ended is not read again.
 */
export function useClipsRun(runId: string, open: boolean): ClipsRunControls {
  const { read } = useClipsSource();
  const [known, setKnown] = useState<ClipsRead>(UNREAD);
  const [reading, setReading] = useState(false);
  const poll = useRef<ReadsFollow | null>(null);
  const ended = useRef(false);

  useEffect(() => {
    if (!open || ended.current) return;
    const { follow, end } = followInBrowser({
      read: (signal) => read(runId, signal),
      began: () => setReading(true),
      heard: (answer) => {
        // the control plane's clock as this page heard it: what a report's time of receipt is measured on (ADR-098)
        const heardAt = new Date(runningNow()).toISOString();
        if (answer.ok && isEnded(answer.value.status)) ended.current = true;
        setReading(false);
        setKnown((previous) => hear(previous, answer, heardAt));
      },
    });
    poll.current = follow;
    return () => {
      end();
      poll.current = null;
      setReading(false);
    };
  }, [open, runId, read]);

  const again = useCallback(() => poll.current?.again(), []);
  return { known, reading, again };
}

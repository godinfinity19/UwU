import { useCallback, useEffect, useState } from 'react';

import { fail, type Failure } from '@/lib/action-result';
import type { GoogleView } from '@/lib/google-way/view';
import { reportTrouble } from '@/lib/observability/client';
import { isFromEarlierBuild } from '@/lib/stale-build';
import { useDoorOpen } from '@/lib/templates/content-repost/open-doors';

import { READ_LIMIT_MS } from '../follow-reads';
import { useClipsSource } from '../clips-source';

/** What waits for Google moves a step a minute at most (`lib/automation/watch.ts`), so it is read no oftener. */
export const READ_EVERY_MS = 60_000;

export type GoogleWay = {
  /** null while the way is shut, and until it was read once */
  readonly view: GoogleView | null;
  readonly refresh: () => void;
  /** ends the permission for a channel; what is said when it could not be */
  readonly stop: (channelId: string) => Promise<Failure | null>;
};

/**
 * The automatic way as the page draws it (ADR-215): read while the way is open for the workspace, again each minute
 * while a video waits and the page is in view, and when `runs` changes, since a wait ends as its run begins. A read
 * is given up after `READ_LIMIT_MS`, or when the page leaves it. One that fails leaves what was there, since the next
 * says more than an error would, and is told to the error tracker (ADR-169).
 */
export function useGoogleWay(runs: number): GoogleWay {
  const { google } = useClipsSource();
  const isOpen = useDoorOpen()('automatic');
  const [view, setView] = useState<GoogleView | null>(null);
  const [turn, setTurn] = useState(0);
  const refresh = useCallback(() => setTurn((n) => n + 1), []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const read = new AbortController();
    const limit = window.setTimeout(() => read.abort(), READ_LIMIT_MS);
    let isWanted = true;
    void google.read(read.signal).then(
      (answer) => {
        if (isWanted && answer.ok) setView(answer.value);
      },
      (error: unknown) => {
        if (isWanted) reportTrouble('google.read', error);
      },
    ).finally(() => window.clearTimeout(limit));
    return () => {
      isWanted = false;
      read.abort();
    };
  }, [google, isOpen, turn, runs]);

  const isWaiting = view?.waits.some((wait) => wait.standing.kind !== 'stopped') ?? false;
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, READ_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [isWaiting, refresh]);

  const stop = useCallback(
    async (channelId: string): Promise<Failure | null> => {
      try {
        const answer = await google.stop(channelId);
        if (!answer.ok) return answer;
        setView(answer.value);
        return null;
      } catch (error) {
        reportTrouble('google.stop', error);
        return fail(isFromEarlierBuild(error) ? 'err.stale.body' : 'clips.err.engine');
      }
    },
    [google],
  );

  return { view: isOpen ? view : null, refresh, stop };
}

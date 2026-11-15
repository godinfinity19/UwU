'use client';

import { useEffect, useState } from 'react';

import { runningNow } from '@/lib/now';

import { hear, UNREAD, type ClipsRead } from './clips-model';
import { followClipsRun } from './clips-poll';
import { useClipsSource } from './clips-source';

/** How often a list asks about each of its clips runs that wait or work: slower than an open run's four seconds. */
const LIST_POLL_MS = 10_000;
/** How many runs one list follows at once: every read counts in the person's 30 engine calls a minute (`paced`). */
export const MOST_FOLLOWED = 3;

/**
 * The clips runs a list shows while they wait or work, each asked of its server every ten seconds until it ends
 * (`followClipsRun`), three at most. What the server says is kept for the run by `readClips` and told to every
 * open page (ADR-091), and it is also handed back here, so a role that may not keep it (a viewer) still sees the
 * run move. A read that fails changes nothing on the list: its row keeps what the workspace holds.
 */
export function useFollowedRuns(runIds: readonly string[]): ReadonlyMap<string, ClipsRead> {
  const { read } = useClipsSource();
  const [heard, setHeard] = useState<ReadonlyMap<string, ClipsRead>>(() => new Map());
  // the ids as one value: a workspace read again hands a new list of the same runs
  const followed = runIds.slice(0, MOST_FOLLOWED).join(' ');

  useEffect(() => {
    const ids = followed.split(' ').filter((id) => id !== '');
    const follows = ids.map((runId) => {
      const follow = followClipsRun(
        {
          read: () => read(runId),
          began: () => undefined,
          heard: (answer) => {
            if (!answer.ok) return;
            const heardAt = new Date(runningNow()).toISOString();
            setHeard((known) => new Map(known).set(runId, hear(known.get(runId) ?? UNREAD, answer, heardAt)));
          },
          setTimer: (fn, ms) => window.setTimeout(fn, ms),
          clearTimer: (timer) => window.clearTimeout(timer),
          isVisible: () => document.visibilityState === 'visible',
        },
        LIST_POLL_MS,
      );
      return follow;
    });
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') follows.forEach((follow) => follow.shown());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      follows.forEach((follow) => follow.stop());
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [followed, read]);

  return heard;
}

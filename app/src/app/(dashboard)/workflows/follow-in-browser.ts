import { reportTrouble } from '@/lib/observability/client';

import { followClipsRun, type ClipsPoll, type ClipsPollDeps, type FollowTrouble } from './clips-poll';

/** A run followed in the browser, and how to stop following it. */
export type BrowserFollow = { readonly poll: ClipsPoll; readonly end: () => void };

/**
 * A run followed in the browser (`followClipsRun`, ADR-169): the window's timers; whether the page is in view; a read
 * at once when the page is seen again or the network comes back, which is when a laptop that slept finds its reads
 * failed; and trouble told to the error tracker. `end` stops the follow and lets go of the page's events.
 */
export function followInBrowser(deps: Pick<ClipsPollDeps<number>, 'read' | 'began' | 'heard'>, ms?: number): BrowserFollow {
  const poll = followClipsRun(
    {
      ...deps,
      troubled: reportFollowTrouble,
      setTimer: (fn, wait) => window.setTimeout(fn, wait),
      clearTimer: (timer) => window.clearTimeout(timer),
      isVisible: () => document.visibilityState === 'visible',
    },
    ms,
  );
  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') poll.shown();
  };
  const onOnline = (): void => poll.online();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  return {
    poll,
    end: () => {
      poll.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    },
  };
}

/** A follow in trouble, told with what failed and whether the browser believed it was online; no run, no name. */
function reportFollowTrouble(trouble: FollowTrouble): void {
  reportTrouble('clips.follow', trouble.cause ?? new Error(trouble.key), {
    key: trouble.key,
    streak: trouble.streak,
    timedOut: trouble.timedOut,
    online: navigator.onLine,
  });
}

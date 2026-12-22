import { reportTrouble, type TroubleSite } from '@/lib/observability/client';

import { followClipsRun, type ClipsPollDeps } from './clips-poll';
import type { FollowTrouble, ReadsFollow } from './follow-reads';
import { followPublishing, type PublishingFollow, type PublishingFollowDeps } from './publishing-follow';

/** Something followed in the browser, and how to stop following it. */
export type BrowserFollow<F> = { readonly follow: F; readonly end: () => void };

/** A run followed in the browser (`followClipsRun`, ADR-169). */
export function followInBrowser(deps: Pick<ClipsPollDeps<number>, 'read' | 'began' | 'heard'>, ms?: number): BrowserFollow<ReadsFollow> {
  return heardByPage(
    followClipsRun(
      {
        ...deps,
        troubled: (trouble) => reportFollowTrouble('clips.follow', trouble),
        setTimer: (fn, wait) => window.setTimeout(fn, wait),
        clearTimer: (timer) => window.clearTimeout(timer),
        isVisible: isPageVisible,
      },
      ms,
    ),
  );
}

/** A run's publishing followed in the browser (`followPublishing`, ADR-169). */
export function followPublishingInBrowser(deps: Pick<PublishingFollowDeps, 'read' | 'advance' | 'heard'>): BrowserFollow<PublishingFollow> {
  return heardByPage(followPublishing({ ...deps, troubled: ({ asked, ...trouble }) => reportFollowTrouble('publishing.follow', trouble, { asked }), isVisible: isPageVisible }));
}

const isPageVisible = (): boolean => document.visibilityState === 'visible';

/**
 * A follow told when the page is seen again and when the network comes back, which is when a laptop that slept finds
 * its reads failed. `end` stops the follow and lets go of the page's events.
 */
function heardByPage<F extends Pick<ReadsFollow, 'shown' | 'online' | 'stop'>>(follow: F): BrowserFollow<F> {
  const onVisibility = (): void => {
    if (isPageVisible()) follow.shown();
  };
  const onOnline = (): void => follow.online();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  return {
    follow,
    end: () => {
      follow.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    },
  };
}

/** A follow in trouble, told with what failed and whether the browser believed it was online; no run, no name. */
function reportFollowTrouble(where: TroubleSite, trouble: FollowTrouble, facts: { readonly asked?: string } = {}): void {
  reportTrouble(where, trouble.cause ?? new Error(trouble.key), {
    ...facts,
    key: trouble.key,
    streak: trouble.streak,
    timedOut: trouble.timedOut,
    online: navigator.onLine,
  });
}

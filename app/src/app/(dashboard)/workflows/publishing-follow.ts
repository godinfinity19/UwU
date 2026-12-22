import type { Failure, Found } from '@/lib/action-result';
import { GaveUp, within } from '@/lib/net/within';
import type { Publication } from '@/lib/publishing/publications';

import { CLIPS_POLL_MS, isLastingReadFailure } from './clips-model';
import { followReads, TROUBLE_AFTER, type FollowClock, type FollowTrouble } from './follow-reads';
import type { RunPublishing } from './publish-actions';
import { isMoving } from './publish/publication-words';

/** How long after an answer a page with a clip on its way asks again. */
export const ADVANCE_EVERY_MS = 15_000;
/**
 * How long a page waits for the server to move its publications before it asks again: each platform is asked inside
 * that one request, and one that does not answer takes fifteen seconds of it (`platform-http.ts`).
 */
export const ADVANCE_LIMIT_MS = 60_000;
/** The least time between a card's own read and the one a change elsewhere asks of it. */
export const LIVE_REREAD_MIN_MS = 3_000;

export type PublishingTrouble = FollowTrouble & { readonly asked: 'read' | 'advance' };

export type PublishingFollowDeps = {
  readonly read: (signal: AbortSignal) => Promise<Found<RunPublishing> | Failure>;
  /** asks the server to move what a platform holds; null for a person who may not publish */
  readonly advance: (() => Promise<Found<{ readonly publications: readonly Publication[] }> | Failure>) | null;
  readonly heard: (state: RunPublishing) => void;
  readonly troubled: (trouble: PublishingTrouble) => void;
  readonly isVisible: () => boolean;
};

export type PublishingFollow = {
  /** a read that begins now or later; answers once it has ended */
  reload(): Promise<void>;
  /** the dashboard heard of a change it did not make: a burst of them is one read, `LIVE_REREAD_MIN_MS` after the last at the least */
  changed(): void;
  /** the run's publications as an action answered them */
  replace(publications: readonly Publication[]): void;
  shown(): void;
  online(): void;
  stop(): void;
};

/** The page's timers, each called by its own name: a browser refuses `clearTimeout` called as another object's member. */
const CLOCK: Omit<FollowClock<ReturnType<typeof setTimeout>>, 'isVisible'> = {
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (timer) => clearTimeout(timer),
};

/** Whether asking again can show anything new, now or once a time has come: one is moving, or one waits for its time. */
const isWatched = (state: RunPublishing | null): boolean => state?.publications.some((one) => isMoving(one.status) || one.status === 'scheduled') ?? false;

/** Whether asking now can show anything new: one is moving, or one waiting has reached its time. */
function isWorthAsking(state: RunPublishing | null, nowMs: number): boolean {
  return state?.publications.some((one) => isMoving(one.status) || (one.status === 'scheduled' && one.scheduledFor !== null && Date.parse(one.scheduledFor) <= nowMs)) ?? false;
}

/**
 * ── A run's publishing, followed by its page (ADR-169) ──────────────────────
 *
 * Read as the page shows and after each change, and asked to move while a platform works. Both go over HTTP, beside
 * the page's server actions and never in their queue: there, one platform that did not answer held the next clip's
 * publish for as long as it was waited on (ISSUES `W-192`).
 *
 * Requests that go side by side answer in any order, so each remembers how many answers were taken when it was asked:
 * one that another answer overtook may be older than it, is dropped, and one more read settles what is true. An
 * advance that says nothing for `ADVANCE_LIMIT_MS` is let go of and never cut off: the server may stand between a
 * platform's answer and the row that keeps it.
 */
export function followPublishing(deps: PublishingFollowDeps): PublishingFollow {
  let state: RunPublishing | null = null;
  let stopped = false;
  /** the answers taken so far */
  let taken = 0;
  let readFrom = 0;
  let readAt = 0;
  let advancing = false;
  /** advances that failed in a row */
  let streak = 0;
  let beat: ReturnType<typeof setTimeout> | null = null;
  let soon: ReturnType<typeof setTimeout> | null = null;

  const take = (next: RunPublishing): void => {
    taken += 1;
    state = next;
    deps.heard(next);
    watch();
  };

  const changed = (): void => {
    if (stopped || soon !== null) return;
    soon = setTimeout(() => {
      soon = null;
      void reads.fresh();
    }, Math.max(0, LIVE_REREAD_MIN_MS - (Date.now() - readAt)));
  };

  /** The next advance, set once there is something to watch and none is set or under way. */
  function watch(): void {
    if (stopped || advancing || beat !== null || deps.advance === null || !isWatched(state)) return;
    const { advance } = deps;
    beat = setTimeout(() => {
      beat = null;
      if (deps.isVisible() && isWorthAsking(state, Date.now())) void advanceOnce(advance);
      else watch();
    }, ADVANCE_EVERY_MS);
  }

  async function advanceOnce(advance: NonNullable<PublishingFollowDeps['advance']>): Promise<void> {
    const from = taken;
    advancing = true;
    let answer: Awaited<ReturnType<typeof advance>> | null = null;
    let cause: unknown = null;
    try {
      answer = await within(ADVANCE_LIMIT_MS, () => advance());
    } catch (error) {
      cause = error;
    }
    advancing = false;
    if (stopped) return;
    if (answer?.ok) {
      streak = 0;
      if (state !== null && taken === from) take({ ...state, publications: answer.value.publications });
      else changed();
    } else {
      streak += 1;
      const timedOut = cause instanceof GaveUp;
      if (timedOut || streak === TROUBLE_AFTER) deps.troubled({ asked: 'advance', key: answer?.key ?? 'pub.err.unreachable', streak, timedOut, cause });
    }
    watch();
  }

  const reads = followReads<RunPublishing, ReturnType<typeof setTimeout>>({
    ...CLOCK,
    isVisible: deps.isVisible,
    read: deps.read,
    began: () => {
      readFrom = taken;
      readAt = Date.now();
    },
    heard: (answer) => {
      if (!answer.ok) return;
      if (taken === readFrom) take(answer.value);
      else changed();
    },
    nextAfter: () => null,
    isLasting: isLastingReadFailure,
    unreachable: 'clips.run.unreachable',
    retryMs: CLIPS_POLL_MS,
    troubled: (trouble) => deps.troubled({ asked: 'read', ...trouble }),
  });

  return {
    reload: reads.fresh,
    changed,
    replace(publications) {
      if (!stopped && state !== null) take({ ...state, publications });
    },
    shown: reads.shown,
    online: reads.online,
    stop() {
      stopped = true;
      if (beat !== null) clearTimeout(beat);
      if (soon !== null) clearTimeout(soon);
      reads.stop();
    },
  };
}

import { fail } from '@/lib/action-result';

import { CLIPS_POLL_MS, isEnded, isLastingReadFailure, type ClipsAnswer } from './clips-model';

/**
 * The longest one read may take before it is given up and counted as failed (ADR-169). The server's own call to the
 * engine stops at ten seconds (`lib/engines/http.ts`); a read that has said nothing for three times that is hung, and
 * must not hold the follow, or the page, for good (ISSUES `BUG-58`).
 */
export const READ_LIMIT_MS = 30_000;

/** The longest wait between two reads of a run whose reads keep failing: a page left for an hour reads within a minute. */
export const RETRY_MAX_MS = 60_000;

/** How many failed reads in a row make a follow's trouble worth telling: one or two are a passing network. */
const TROUBLE_AFTER = 3;

/** A read that ran past `READ_LIMIT_MS` and was given up. */
export class ReadTimedOut extends Error {
  override name = 'ReadTimedOut';
  constructor() {
    super(`A read of a run said nothing for ${READ_LIMIT_MS / 1000} s and was given up.`);
  }
}

/** A follow that keeps failing, or a read that ran past its time: what failed, how many times in a row, and what was thrown. */
export type FollowTrouble = {
  readonly key: string;
  readonly streak: number;
  readonly timedOut: boolean;
  /** what the read threw (the network, a page that was not an answer, a read given up); null for a refusal the server said */
  readonly cause: unknown;
};

/** What following a run needs from the page: the read, timers, whether the page is in view, and where answers go. */
export type ClipsPollDeps<Timer> = {
  /** one read; its signal is aborted when the read runs past its time or the following stops */
  read(signal: AbortSignal): Promise<ClipsAnswer>;
  /** a read is starting: the page may say it is asking */
  began(): void;
  heard(answer: ClipsAnswer): void;
  /** the following is in trouble: worth telling whoever watches the product (`reportTrouble`) */
  troubled?(trouble: FollowTrouble): void;
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(timer: Timer): void;
  isVisible(): boolean;
};

export type ClipsPoll = {
  /** the page is in view again: a read that fell due while it was hidden, or one waiting after a failure, happens now */
  shown(): void;
  /** the network is back: a read waiting after a failure happens now */
  online(): void;
  /** the person asks: a read now, unless one is under way or the next is already set after a read that worked */
  again(): void;
  /** no read starts after this, and the read under way is given up and its answer dropped */
  stop(): void;
};

/** The wait before the next read after `streak` failed reads in a row: the follow's own beat, doubled each time, a minute at most. */
export function retryWait(ms: number, streak: number): number {
  return Math.min(ms * 2 ** Math.max(0, streak - 1), RETRY_MAX_MS);
}

/**
 * Follow one run of clips: read it now, then every four seconds while it has not ended, and never two reads at once
 * (ADR-169). A page out of sight reads nothing: the read that falls due waits until the page is seen again. A run
 * that has ended is not read again.
 *
 * A read that fails is read again after a growing wait (`retryWait`), and at once when the page is seen again, the
 * network returns or the person asks; only a refusal that lasts until someone acts (`isLastingReadFailure`: the
 * run is gone, or clips are set up or the engine connected again; never a sign-in, which a passing failure to check
 * it also says) stops the following, and the page offers to read again (`again`). A read
 * that says nothing for `READ_LIMIT_MS` is given up, its signal aborted and its late answer dropped: one read that
 * hung once held a card still for three hours (ISSUES `BUG-58`). The third failure in a row, and every read given
 * up, is told (`troubled`).
 *
 * Framework-free, so it is tested with fake timers; `use-clips-run.ts` gives it the browser's.
 */
export function followClipsRun<Timer>(deps: ClipsPollDeps<Timer>, ms: number = CLIPS_POLL_MS): ClipsPoll {
  let stopped = false;
  /** the read under way; aborting it gives it up */
  let reading: AbortController | null = null;
  let due = false;
  /** failed reads in a row; 0 once one works */
  let streak = 0;
  let next: { readonly handle: Timer } | null = null;

  const cancelNext = (): void => {
    if (next !== null) deps.clearTimer(next.handle);
    next = null;
  };
  const readAfter = (wait: number): void => {
    next = {
      handle: deps.setTimer(() => {
        next = null;
        if (deps.isVisible()) void read();
        else due = true;
      }, wait),
    };
  };
  /** A read now, in place of the wait that was set. */
  const readNow = (): void => {
    if (stopped || reading !== null) return;
    cancelNext();
    void read();
  };

  async function read(): Promise<void> {
    if (stopped || reading !== null) return;
    const controller = new AbortController();
    reading = controller;
    due = false;
    deps.began();
    const limit = deps.setTimer(() => controller.abort(new ReadTimedOut()), READ_LIMIT_MS);
    let answer: ClipsAnswer;
    let cause: unknown = null;
    try {
      // a read that does not listen to its signal is given up all the same
      answer = await Promise.race([deps.read(controller.signal), givenUp(controller.signal)]);
    } catch (error) {
      // no answer in words: the network, a page that was not an answer, a read given up
      cause = error;
      answer = fail('clips.run.unreachable');
    }
    deps.clearTimer(limit);
    reading = null;
    if (stopped) return;
    deps.heard(answer);
    if (answer.ok) {
      streak = 0;
      if (!isEnded(answer.value.status)) readAfter(ms);
      return;
    }
    streak += 1;
    const timedOut = cause instanceof ReadTimedOut;
    if (timedOut || streak === TROUBLE_AFTER) deps.troubled?.({ key: answer.key, streak, timedOut, cause });
    if (!isLastingReadFailure(answer.key)) readAfter(retryWait(ms, streak));
  }

  void read();

  /** A read waits after a failure, or fell due while the page was hidden. */
  const owed = (): boolean => due || (streak > 0 && next !== null);

  return {
    shown() {
      if (owed()) readNow();
    },
    online() {
      if (owed()) readNow();
    },
    again() {
      if (streak > 0 || next === null) readNow();
    },
    stop() {
      stopped = true;
      cancelNext();
      reading?.abort();
    },
  };
}

/** A promise that fails as the signal is aborted, with the abort's reason. */
function givenUp(signal: AbortSignal): Promise<never> {
  const gaveUp = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  // the read may win the race and this never settle; a late abort must not be an unhandled rejection
  gaveUp.catch(() => undefined);
  return gaveUp;
}

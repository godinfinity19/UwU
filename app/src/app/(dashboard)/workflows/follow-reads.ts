import { fail, type Failure, type Found } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';

/**
 * The longest one read may take before it is given up and counted as failed (ADR-169). The server's own call to an
 * engine stops at ten seconds (`lib/engines/http.ts`); a read that has said nothing for three times that is hung, and
 * must not hold the follow, or the page, for good (ISSUES `BUG-58`).
 */
export const READ_LIMIT_MS = 30_000;

/** The longest wait between two reads that keep failing: a page left for an hour reads within a minute. */
export const RETRY_MAX_MS = 60_000;

/** How many failures in a row make a follow's trouble worth telling: one or two are a passing network. */
export const TROUBLE_AFTER = 3;

/** A read that ran past `READ_LIMIT_MS` and was given up. */
export class ReadTimedOut extends Error {
  override name = 'ReadTimedOut';
  constructor() {
    super(`A read said nothing for ${READ_LIMIT_MS / 1000} s and was given up.`);
  }
}

/** A follow that keeps failing, or a request that ran past its time: what failed, how many times in a row, and what was thrown. */
export type FollowTrouble = {
  readonly key: string;
  readonly streak: number;
  readonly timedOut: boolean;
  /** what the request threw (the network, a page that was not an answer, one given up); null for a refusal the server said */
  readonly cause: unknown;
};

/** What a follow needs from its page: timers, and whether the page is in view. */
export type FollowClock<Timer> = {
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(timer: Timer): void;
  isVisible(): boolean;
};

/** What is followed: one read of it, when the next is due, and where its answers go. */
export type FollowReadsDeps<T, Timer> = FollowClock<Timer> & {
  /** one read; its signal is aborted when the read runs past its time or the following stops */
  read(signal: AbortSignal): Promise<Found<T> | Failure>;
  /** a read is starting: the page may say it is asking */
  began(): void;
  heard(answer: Found<T> | Failure): void;
  /** the wait before the next read after one that worked; null when nothing new can come by itself */
  nextAfter(value: T): number | null;
  /** a refusal that would be said again until a person acts: the following stops at it */
  isLasting(key: MessageKey): boolean;
  /** our word for a read no answer came back to */
  readonly unreachable: MessageKey;
  /** the wait after a first failed read, doubled with each one after it (`retryWait`) */
  readonly retryMs: number;
  /** the following is in trouble: worth telling whoever watches the product (`reportTrouble`) */
  troubled?(trouble: FollowTrouble): void;
};

export type ReadsFollow = {
  /** the page is in view again: a read that fell due while it was hidden, or one waiting after a failure, happens now */
  shown(): void;
  /** the network is back: a read waiting after a failure happens now */
  online(): void;
  /** the person asks: a read now, unless one is under way or the next is already set after a read that worked */
  again(): void;
  /**
   * what is read has changed: a read that begins after this call, so one more after a read already under way, which
   * may have looked before the change. Answers once such a read has ended, or the following has
   */
  fresh(): Promise<void>;
  /** no read starts after this, and the read under way is given up and its answer dropped */
  stop(): void;
};

/** The wait before the next read after `streak` failed reads in a row: doubled each time, a minute at most. */
export function retryWait(ms: number, streak: number): number {
  return Math.min(ms * 2 ** Math.max(0, streak - 1), RETRY_MAX_MS);
}

/**
 * ── Something read again and again over HTTP (ADR-169) ──────────────────────
 *
 * Read it now, then whenever `nextAfter` says, and never two reads at once. A page out of sight reads nothing by
 * itself: the read that falls due waits until the page is seen again.
 *
 * A read that fails is read again after a growing wait (`retryWait`), and at once when the page is seen again, the
 * network returns or the person asks; only a refusal that lasts until someone acts (`isLasting`) stops the following,
 * and the page may ask again (`again`, `fresh`). A read that says nothing for `READ_LIMIT_MS` is given up, its signal
 * aborted and its late answer dropped: one read that hung once held a card still for three hours (ISSUES `BUG-58`).
 * The third failure in a row, and every read given up, is told (`troubled`).
 *
 * Framework-free, so it is tested with fake timers; `follow-in-browser.ts` gives it the browser's.
 */
export function followReads<T, Timer>(deps: FollowReadsDeps<T, Timer>): ReadsFollow {
  let stopped = false;
  /** the read under way; aborting it gives it up */
  let reading: AbortController | null = null;
  let due = false;
  /** what is read changed while the read under way was reading */
  let changed = false;
  /** whoever waits for a read that began after they asked */
  let waiting: (() => void)[] = [];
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
  const answerWaiting = (): void => {
    const answered = waiting;
    waiting = [];
    answered.forEach((answer) => answer());
  };

  async function read(): Promise<void> {
    if (stopped || reading !== null) return;
    const controller = new AbortController();
    reading = controller;
    due = false;
    changed = false;
    deps.began();
    const limit = deps.setTimer(() => controller.abort(new ReadTimedOut()), READ_LIMIT_MS);
    let answer: Found<T> | Failure;
    let cause: unknown = null;
    try {
      // a read that does not listen to its signal is given up all the same
      answer = await Promise.race([deps.read(controller.signal), givenUp(controller.signal)]);
    } catch (error) {
      // no answer in words: the network, a page that was not an answer, a read given up
      cause = error;
      answer = fail(deps.unreachable);
    }
    deps.clearTimer(limit);
    reading = null;
    if (stopped) return;
    deps.heard(answer);
    if (answer.ok) {
      streak = 0;
      if (changed) return void read();
      const wait = deps.nextAfter(answer.value);
      if (wait !== null) readAfter(wait);
    } else {
      streak += 1;
      const timedOut = cause instanceof ReadTimedOut;
      if (timedOut || streak === TROUBLE_AFTER) deps.troubled?.({ key: answer.key, streak, timedOut, cause });
      if (!deps.isLasting(answer.key)) readAfter(retryWait(deps.retryMs, streak));
    }
    answerWaiting();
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
    fresh() {
      if (stopped) return Promise.resolve();
      if (reading !== null) changed = true;
      else readNow();
      return new Promise((resolve) => waiting.push(resolve));
    },
    stop() {
      stopped = true;
      cancelNext();
      reading?.abort();
      answerWaiting();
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

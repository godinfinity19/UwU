import { fail } from '@/lib/action-result';

import { CLIPS_POLL_MS, isEnded, type ClipsAnswer } from './clips-model';

/** What following a run needs from the page: the read, timers, whether the page is in view, and where answers go. */
export type ClipsPollDeps<Timer> = {
  read(): Promise<ClipsAnswer>;
  /** a read is starting: the page may say it is asking */
  began(): void;
  heard(answer: ClipsAnswer): void;
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(timer: Timer): void;
  isVisible(): boolean;
};

export type ClipsPoll = {
  /** the page is in view again: a read that fell due while it was hidden happens now */
  shown(): void;
  /** read now, after a read that failed; nothing while one is under way or the next is already set */
  again(): void;
  /** no read starts after this, and an answer still on its way is dropped */
  stop(): void;
};

/**
 * Follow one run of clips: read it now, then every four seconds while it has
 * not ended, and never two reads at once. A page out of sight reads nothing:
 * the read that falls due waits until the page is seen again. A run that has
 * ended is not read again. A read that fails stops the following, and the
 * page offers to read again (`again`); one that fails by throwing (the network,
 * a deploy in between) is said in words like any other.
 *
 * Framework-free, so it is tested with fake timers; `use-clips-run.ts` gives it
 * the browser's.
 */
export function followClipsRun<Timer>(deps: ClipsPollDeps<Timer>, ms: number = CLIPS_POLL_MS): ClipsPoll {
  let stopped = false;
  let busy = false;
  let due = false;
  let timer: { readonly handle: Timer } | null = null;

  const arm = (): void => {
    timer = {
      handle: deps.setTimer(() => {
        timer = null;
        if (deps.isVisible()) void read();
        else due = true;
      }, ms),
    };
  };

  async function read(): Promise<void> {
    if (stopped || busy) return;
    busy = true;
    due = false;
    deps.began();
    let answer: ClipsAnswer;
    try {
      answer = await deps.read();
    } catch {
      // the request never got an answer: the person reads that the run could not be read, and may try again
      answer = fail('clips.run.unreachable');
    }
    busy = false;
    if (stopped) return;
    deps.heard(answer);
    if (answer.ok && !isEnded(answer.value.status)) arm();
  }

  void read();

  return {
    shown() {
      if (due) void read();
    },
    again() {
      if (timer === null) void read();
    },
    stop() {
      stopped = true;
      if (timer !== null) deps.clearTimer(timer.handle);
      timer = null;
    },
  };
}

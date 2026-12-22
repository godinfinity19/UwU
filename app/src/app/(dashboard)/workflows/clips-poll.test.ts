import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';

import type { ClipsRunView } from './clips-actions';
import type { ClipsAnswer } from './clips-model';
import { followClipsRun, type ClipsPollDeps } from './clips-poll';
import { READ_LIMIT_MS, ReadTimedOut, retryWait, RETRY_MAX_MS, type FollowTrouble } from './follow-reads';

const view = (status: ClipsRunView['status']): ClipsRunView => ({ status, progress: null, error: null, clips: [], dropped: [], format: 'clips', madeAsAsked: true, hooks: null });
const RUNNING = ok(view('running'));
const SUCCEEDED = ok(view('succeeded'));
const FAILED = ok(view('failed'));
/** a refusal that passes: the engine could not answer just then */
const BUSY = fail('clips.err.engine');
/** a refusal that lasts until someone acts: the engine no longer takes the connection's run key */
const SET_UP_AGAIN = fail('clips.err.notSetUp');

/** Lets the answers already given reach the poll. The poll's own timers are the rig's, so this one is real. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

type Step = (signal: AbortSignal) => Promise<ClipsAnswer>;
const answer = (given: ClipsAnswer): Step => () => Promise.resolve(given);
/** a read the network dropped on its way */
const dropped: Step = () => Promise.reject(new TypeError('Failed to fetch'));

/** A read that waits until the test hands it its answer, and never listens to its signal. */
function held(): { step: Step; give: (given: ClipsAnswer) => void; signal: () => AbortSignal | null } {
  let give: (given: ClipsAnswer) => void = () => undefined;
  let seen: AbortSignal | null = null;
  return {
    step: (signal) => {
      seen = signal;
      return new Promise((resolve) => (give = resolve));
    },
    give: (given) => give(given),
    signal: () => seen,
  };
}

type Timer = { readonly fn: () => void; readonly ms: number; live: boolean };

/** A page with timers the test fires by hand: what was read, heard and reported is written down. */
function rig(script: Step[]) {
  const timers: Timer[] = [];
  const log: string[] = [];
  const troubles: FollowTrouble[] = [];
  let visible = true;
  let reads = 0;
  const deps: ClipsPollDeps<number> = {
    read: (signal) => {
      const step = script[reads];
      reads += 1;
      if (!step) throw new Error('the poll read past its script');
      return step(signal);
    },
    began: () => log.push('began'),
    heard: (given) => log.push(given.ok ? given.value.status : `refused ${given.key}`),
    troubled: (trouble) => troubles.push(trouble),
    setTimer: (fn, ms) => timers.push({ fn, ms, live: true }) - 1,
    clearTimer: (timer) => {
      const found = timers[timer];
      if (found) found.live = false;
    },
    isVisible: () => visible,
  };
  const isLimit = (timer: Timer): boolean => timer.ms === READ_LIMIT_MS;
  const goOff = (timer: Timer | undefined): void => {
    if (!timer) throw new Error('no such timer is set');
    timer.live = false;
    timer.fn();
  };
  return {
    deps,
    log,
    troubles,
    reads: () => reads,
    /** the waits set between reads that are still to go off; a read's own time limit is not one */
    waits: () => timers.filter((timer) => timer.live && !isLimit(timer)).map((timer) => timer.ms),
    /** every timer ever set and not cleared, the time limits too */
    live: () => timers.filter((timer) => timer.live).length,
    hide: () => (visible = false),
    show: () => (visible = true),
    /** the wait set last goes off */
    wait: () => goOff(timers.filter((timer) => timer.live && !isLimit(timer)).at(-1)),
    /** the time limit of the read under way goes off */
    limit: () => goOff(timers.filter((timer) => timer.live && isLimit(timer)).at(-1)),
  };
}

describe('following a run of clips', () => {
  it('reads at once, then every four seconds while the run has not ended, and stops when it ends', async () => {
    const r = rig([answer(RUNNING), answer(RUNNING), answer(SUCCEEDED)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'running']);
    expect(r.waits()).toEqual([4_000]);

    r.wait();
    await settle();
    r.wait();
    await settle();
    expect(r.log).toEqual(['began', 'running', 'began', 'running', 'began', 'succeeded']);
    // nothing is left set after the end, not even a read's time limit: a run that has ended says nothing new
    expect(r.live()).toBe(0);
  });

  it('stops at a failed run as at a finished one', async () => {
    const r = rig([answer(FAILED)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'failed']);
    expect(r.live()).toBe(0);
  });

  it('reads nothing while the page is hidden, and reads what fell due once the page is seen', async () => {
    const r = rig([answer(RUNNING), answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    r.hide();
    r.wait();
    await settle();
    expect(r.reads()).toBe(1);

    r.show();
    poll.shown();
    await settle();
    expect(r.reads()).toBe(2);
    // seen again with nothing due: no extra read
    poll.shown();
    await settle();
    expect(r.reads()).toBe(2);
  });

  it('reads again after a read the network dropped, waiting longer each time it fails, and goes back to its beat once one works', async () => {
    const r = rig([dropped, dropped, dropped, answer(RUNNING), answer(RUNNING)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'refused clips.run.unreachable']);
    expect(r.waits()).toEqual([4_000]);

    r.wait();
    await settle();
    expect(r.waits()).toEqual([8_000]);
    r.wait();
    await settle();
    expect(r.waits()).toEqual([16_000]);
    r.wait();
    await settle();
    expect(r.log.at(-1)).toBe('running');
    expect(r.waits()).toEqual([4_000]);
  });

  it('reads again after a refusal that passes, as after the network', async () => {
    const r = rig([answer(BUSY), answer(RUNNING)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'refused clips.err.engine']);
    expect(r.waits()).toEqual([4_000]);
    r.wait();
    await settle();
    expect(r.log.at(-1)).toBe('running');
  });

  it('never waits more than a minute between two reads, however long the reads keep failing', () => {
    expect(retryWait(4_000, 1)).toBe(4_000);
    expect(retryWait(4_000, 5)).toBe(RETRY_MAX_MS);
    expect(retryWait(10_000, 2)).toBe(20_000);
    expect(retryWait(10_000, 40)).toBe(RETRY_MAX_MS);
    expect(RETRY_MAX_MS).toBe(60_000);
  });

  it('stops at a refusal that lasts, and reads again only when asked', async () => {
    const r = rig([answer(SET_UP_AGAIN), answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'refused clips.err.notSetUp']);
    expect(r.waits()).toEqual([]);
    // the page seen again, or the network back, does not set clips up again: the person does, and asks
    poll.shown();
    poll.online();
    await settle();
    expect(r.reads()).toBe(1);

    poll.again();
    await settle();
    expect(r.log.at(-1)).toBe('running');
    expect(r.waits()).toEqual([4_000]);
    // the next read is already set after one that worked: asking again does not add one
    poll.again();
    await settle();
    expect(r.reads()).toBe(2);
  });

  it('reads at once, instead of waiting, when the page is seen, the network returns or the person asks after a failure', async () => {
    const r = rig([dropped, dropped, dropped, answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    poll.shown();
    await settle();
    expect(r.reads()).toBe(2);
    poll.online();
    await settle();
    expect(r.reads()).toBe(3);
    poll.again();
    await settle();
    expect(r.reads()).toBe(4);
    expect(r.log.at(-1)).toBe('running');
    // the waits it gave up were cleared: one wait is set, the one after the read that worked
    expect(r.waits()).toEqual([4_000]);
  });

  it('gives up a read that runs past its time limit, counts it as failed, reads again, and drops its late answer', async () => {
    const first = held();
    const r = rig([first.step, answer(RUNNING)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began']);

    r.limit();
    await settle();
    expect(first.signal()?.aborted).toBe(true);
    expect(r.log).toEqual(['began', 'refused clips.run.unreachable']);
    expect(r.troubles).toHaveLength(1);
    expect(r.troubles[0]).toMatchObject({ key: 'clips.run.unreachable', streak: 1, timedOut: true });
    expect(r.troubles[0]?.cause).toBeInstanceOf(ReadTimedOut);

    first.give(SUCCEEDED);
    await settle();
    expect(r.log).toEqual(['began', 'refused clips.run.unreachable']);
    r.wait();
    await settle();
    expect(r.log.at(-1)).toBe('running');
  });

  it('tells of its trouble on the third failure in a row, with what failed, and not before', async () => {
    const r = rig([dropped, answer(BUSY), dropped, dropped, answer(RUNNING), dropped]);
    followClipsRun(r.deps);
    await settle();
    r.wait();
    await settle();
    expect(r.troubles).toEqual([]);

    r.wait();
    await settle();
    expect(r.troubles).toHaveLength(1);
    expect(r.troubles[0]).toMatchObject({ key: 'clips.run.unreachable', streak: 3, timedOut: false });
    expect(r.troubles[0]?.cause).toBeInstanceOf(TypeError);
    // a fourth failure is the same trouble, already told
    r.wait();
    await settle();
    expect(r.troubles).toHaveLength(1);
    // a read that works ends the streak: one failure after it tells nothing
    r.wait();
    await settle();
    r.wait();
    await settle();
    expect(r.troubles).toHaveLength(1);
  });

  it('never reads twice at once', async () => {
    const first = held();
    const r = rig([first.step, answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    poll.again();
    poll.online();
    r.hide();
    r.show();
    poll.shown();
    await settle();
    expect(r.reads()).toBe(1);
    first.give(RUNNING);
    await settle();
    expect(r.log).toEqual(['began', 'running']);
  });

  it('once stopped, gives up the read under way, drops its answer and reads nothing more', async () => {
    const first = held();
    const r = rig([first.step]);
    const poll = followClipsRun(r.deps);
    poll.stop();
    expect(first.signal()?.aborted).toBe(true);
    first.give(RUNNING);
    await settle();
    expect(r.log).toEqual(['began']);
    expect(r.troubles).toEqual([]);
    expect(r.live()).toBe(0);
  });

  it('once stopped, clears the read it had set, and reads nothing if that timer goes off anyway', async () => {
    const r = rig([answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    poll.stop();
    expect(r.live()).toBe(0);
    poll.again();
    poll.shown();
    poll.online();
    await settle();
    expect(r.reads()).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';

import type { ClipsRunView } from './clips-actions';
import type { ClipsAnswer } from './clips-model';
import { followClipsRun, type ClipsPollDeps } from './clips-poll';

const view = (status: ClipsRunView['status']): ClipsRunView => ({ status, progress: null, error: null, clips: [], dropped: [], format: 'clips', madeAsAsked: true, hooks: null });
const RUNNING = ok(view('running'));
const SUCCEEDED = ok(view('succeeded'));
const FAILED = ok(view('failed'));
const REFUSED = fail('clips.err.engine');

/** Lets the answers already given reach the poll. The poll's own timers are the rig's, so this one is real. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

type Step = () => Promise<ClipsAnswer>;
const answer = (given: ClipsAnswer): Step => () => Promise.resolve(given);

/** A read that waits until the test hands it its answer. */
function held(): { step: Step; give: (given: ClipsAnswer) => void } {
  let give: (given: ClipsAnswer) => void = () => undefined;
  return { step: () => new Promise((resolve) => (give = resolve)), give: (given) => give(given) };
}

/** A page with timers the test fires by hand: what was read and heard is written to `log`. */
function rig(script: Step[]) {
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const log: string[] = [];
  let visible = true;
  let reads = 0;
  const deps: ClipsPollDeps<number> = {
    read: () => {
      const step = script[reads];
      reads += 1;
      if (!step) throw new Error('the poll read past its script');
      return step();
    },
    began: () => log.push('began'),
    heard: (given) => log.push(given.ok ? given.value.status : `refused ${given.key}`),
    setTimer: (fn, ms) => timers.push({ fn, ms, cleared: false }) - 1,
    clearTimer: (timer) => {
      const found = timers[timer];
      if (found) found.cleared = true;
    },
    isVisible: () => visible,
  };
  return {
    deps,
    log,
    timers,
    reads: () => reads,
    hide: () => (visible = false),
    show: () => (visible = true),
    /** the last timer set goes off */
    fire: () => {
      const last = timers.at(-1);
      if (!last || last.cleared) throw new Error('no timer is set');
      last.fn();
    },
  };
}

describe('following a run of clips', () => {
  it('reads at once, then every four seconds while the run has not ended, and stops when it ends', async () => {
    const r = rig([answer(RUNNING), answer(RUNNING), answer(SUCCEEDED)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'running']);
    expect(r.timers.map((timer) => timer.ms)).toEqual([4_000]);

    r.fire();
    await settle();
    r.fire();
    await settle();
    expect(r.log).toEqual(['began', 'running', 'began', 'running', 'began', 'succeeded']);
    // nothing is set after the end: a run that has ended says nothing new
    expect(r.timers).toHaveLength(2);
  });

  it('stops at a failed run as at a finished one', async () => {
    const r = rig([answer(FAILED)]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'failed']);
    expect(r.timers).toHaveLength(0);
  });

  it('reads nothing while the page is hidden, and reads what fell due once the page is seen', async () => {
    const r = rig([answer(RUNNING), answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    r.hide();
    r.fire();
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

  it('stops following after a read the server refused, and reads again when asked', async () => {
    const r = rig([answer(REFUSED), answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'refused clips.err.engine']);
    expect(r.timers).toHaveLength(0);

    poll.again();
    await settle();
    expect(r.log.at(-1)).toBe('running');
    expect(r.timers).toHaveLength(1);
    // the next read is already set: asking again does not add one
    poll.again();
    await settle();
    expect(r.reads()).toBe(2);
  });

  it('says a read that never got an answer in words, as any other refusal', async () => {
    const r = rig([() => Promise.reject(new Error('Failed to fetch'))]);
    followClipsRun(r.deps);
    await settle();
    expect(r.log).toEqual(['began', 'refused clips.run.unreachable']);
    expect(r.timers).toHaveLength(0);
  });

  it('never reads twice at once', async () => {
    const first = held();
    const r = rig([first.step, answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    poll.again();
    r.hide();
    r.show();
    poll.shown();
    await settle();
    expect(r.reads()).toBe(1);
    first.give(RUNNING);
    await settle();
    expect(r.log).toEqual(['began', 'running']);
  });

  it('once stopped, starts no read and drops an answer still on its way', async () => {
    const first = held();
    const r = rig([first.step]);
    const poll = followClipsRun(r.deps);
    poll.stop();
    first.give(RUNNING);
    await settle();
    expect(r.log).toEqual(['began']);
    expect(r.timers).toHaveLength(0);
  });

  it('once stopped, clears the read it had set, and reads nothing if that timer goes off anyway', async () => {
    const r = rig([answer(RUNNING)]);
    const poll = followClipsRun(r.deps);
    await settle();
    poll.stop();
    expect(r.timers[0]?.cleared).toBe(true);
    r.timers[0]?.fn();
    poll.again();
    await settle();
    expect(r.reads()).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';

import { drawProgress, keepProgress, progressViewOf, reportedShare, type ProgressReport, type RunProgress, type Stage } from './model';

/**
 * The run every example below starts from: 200 expected seconds in three
 * stages, the first done, the second half way after 30 of its 60 seconds.
 */
const FETCH: Stage = { id: 'fetch', expected: 40, state: 'done', elapsed: 38 };
const LISTEN: Stage = { id: 'listen', expected: 60, state: 'running', fraction: 0.5, elapsed: 30 };
const RENDER: Stage = { id: 'render', expected: 100, state: 'pending' };

const RECEIVED = '2026-11-11T19:00:00.000Z';
const AT = Date.parse(RECEIVED);
const after = (seconds: number): number => AT + seconds * 1000;

function kept(stages: readonly Stage[], floor?: number): RunProgress {
  const progress = keepProgress(null, { seq: 1, stages }, RECEIVED);
  return floor === undefined ? progress : { ...progress, floor };
}

describe('the share of a run that is done, from a report alone', () => {
  it('weighs each stage by the seconds it is expected to take', () => {
    expect(reportedShare([FETCH, LISTEN, RENDER])).toBeCloseTo(0.35, 6); // (40 + 30) of 200
  });

  it('leaves a skipped stage out of the whole', () => {
    const stages: Stage[] = [FETCH, { id: 'clean', expected: 60, state: 'skipped' }, RENDER];
    expect(reportedShare(stages)).toBeCloseTo(40 / 140, 6);
  });

  it('is the whole run once every stage is done, and nothing before any starts', () => {
    expect(reportedShare([FETCH, { ...LISTEN, state: 'done', fraction: undefined }, { ...RENDER, state: 'done' }])).toBe(1);
    expect(reportedShare([{ ...FETCH, state: 'pending' }, RENDER])).toBe(0);
  });

  it('counts a failed stage as far as it got', () => {
    expect(reportedShare([FETCH, { ...LISTEN, state: 'failed', fraction: 0.25 }, RENDER])).toBeCloseTo(0.275, 6); // (40 + 15) of 200
  });
});

describe('keeping the newest report', () => {
  const first = keepProgress(null, { seq: 4, stages: [FETCH, LISTEN, RENDER] }, RECEIVED);

  it('stamps when it arrived and how far the run had come', () => {
    expect(first.seq).toBe(4);
    expect(first.receivedAt).toBe(RECEIVED);
    expect(first.floor).toBeCloseTo(0.35, 6);
  });

  it('hands back what it had when a report is not newer: a repeat, or one that arrived late', () => {
    const repeat: ProgressReport = { seq: 4, stages: [FETCH, { ...LISTEN, fraction: 0.9 }, RENDER] };
    const late: ProgressReport = { seq: 3, stages: [{ ...FETCH, state: 'running', fraction: 0.1 }, RENDER] };
    expect(keepProgress(first, repeat, '2026-11-11T19:00:09.000Z')).toBe(first);
    expect(keepProgress(first, late, '2026-11-11T19:00:09.000Z')).toBe(first);
  });

  it('never lets a revised plan take the run back', () => {
    // the producer learned the render is three times longer than it thought: (40 + 30) of 400 is 0.175
    const revised: ProgressReport = { seq: 5, stages: [FETCH, LISTEN, { ...RENDER, expected: 300 }] };
    const next = keepProgress(first, revised, '2026-11-11T19:00:05.000Z');
    expect(next.seq).toBe(5);
    expect(reportedShare(next.stages)).toBeCloseTo(0.175, 6);
    expect(next.floor).toBeCloseTo(0.35, 6);
  });
});

describe('the picture of a run at a moment', () => {
  const progress = kept([FETCH, LISTEN, RENDER]);

  it('is the report itself at the moment it arrived', () => {
    const picture = drawProgress(progress, after(0));
    expect(picture.share).toBeCloseTo(0.35, 6);
    expect(picture.phase).toBe('running');
    expect(picture.stage?.id).toBe('listen');
    expect(picture.position).toBe(2);
    expect(picture.count).toBe(3);
    expect(picture.secondsLeft).toBeCloseTo(130, 6); // half of 60, then 100
  });

  it('moves between reports at the pace the running stage has kept', () => {
    // on plan: 30 s for half of 60 s, so 6 s more is another tenth of the stage
    const picture = drawProgress(progress, after(6));
    expect(picture.share).toBeCloseTo(0.38, 6); // (40 + 36) of 200
    expect(picture.secondsLeft).toBeCloseTo(124, 6);
  });

  it('moves half as fast in a stage that is taking twice its expected time', () => {
    const slow = kept([FETCH, { ...LISTEN, elapsed: 60 }, RENDER]);
    expect(drawProgress(slow, after(6)).share).toBeCloseTo(0.365, 6); // (40 + 33) of 200
    expect(drawProgress(slow, after(0)).secondsLeft).toBeCloseTo(160, 6); // 60 more for the stage, then 100
  });

  it('stops moving a few seconds after the last report, and says the run has gone quiet', () => {
    const picture = drawProgress(progress, after(60));
    expect(picture.share).toBeCloseTo(0.41, 6); // twelve seconds of movement and no more: (40 + 42) of 200
    expect(picture.phase).toBe('quiet');
    expect(picture.secondsLeft).toBeNull();
  });

  it('never finishes a stage on its own', () => {
    const nearly = kept([FETCH, { ...LISTEN, fraction: 0.98, elapsed: 58.8 }, RENDER]);
    expect(drawProgress(nearly, after(10)).share).toBeCloseTo((40 + 0.99 * 60) / 200, 6);
  });

  it('draws a stage that cannot measure itself by its time, and holds it short of done', () => {
    const blind = (elapsed: number): RunProgress => kept([FETCH, { id: 'listen', expected: 100, state: 'running', elapsed }, RENDER]);
    expect(drawProgress(blind(20), after(0)).share).toBeCloseTo((40 + 20) / 240, 6);
    expect(drawProgress(blind(20), after(5)).share).toBeCloseTo((40 + 25) / 240, 6);
    expect(drawProgress(blind(500), after(5)).share).toBeCloseTo((40 + 90) / 240, 6);
  });

  it('never draws less than the run has already shown', () => {
    expect(drawProgress(kept([FETCH, LISTEN, RENDER], 0.5), after(3)).share).toBe(0.5);
  });

  it('does not move back when the page reads its clock a little behind', () => {
    expect(drawProgress(progress, after(-4)).share).toBeCloseTo(0.35, 6);
    // a stage drawn by its time would lose four seconds of it
    const blind = kept([FETCH, { id: 'listen', expected: 100, state: 'running', elapsed: 20 }, RENDER]);
    expect(drawProgress(blind, after(-4)).share).toBeCloseTo((40 + 20) / 240, 6);
  });

  it('is waiting its turn before any stage starts', () => {
    const picture = drawProgress(kept([{ ...FETCH, state: 'pending', elapsed: undefined }, RENDER]), after(40));
    expect(picture.phase).toBe('queued');
    expect(picture.share).toBe(0);
    expect(picture.stage?.id).toBe('fetch');
    expect(picture.position).toBe(1);
    expect(picture.secondsLeft).toBeNull();
  });

  it('is whole and finished when every stage is done', () => {
    const done = kept([FETCH, { ...LISTEN, state: 'done', fraction: undefined, elapsed: 61 }, { ...RENDER, state: 'done', elapsed: 97 }]);
    const picture = drawProgress(done, after(90));
    expect(picture.share).toBe(1);
    expect(picture.phase).toBe('finished');
    expect(picture.stage?.id).toBe('render');
    expect(picture.secondsLeft).toBeNull();
  });

  it('stays where a stage failed, and names it', () => {
    const failed = kept([FETCH, { ...LISTEN, state: 'failed', fraction: 0.25, elapsed: 15 }, RENDER]);
    const picture = drawProgress(failed, after(45));
    expect(picture.phase).toBe('failed');
    expect(picture.share).toBeCloseTo(0.275, 6);
    expect(picture.stage?.id).toBe('listen');
    expect(picture.position).toBe(2);
  });

  it('counts only the stages that run', () => {
    const picture = drawProgress(kept([FETCH, { id: 'clean', expected: 30, state: 'skipped' }, LISTEN, RENDER]), after(0));
    expect(picture.position).toBe(2);
    expect(picture.count).toBe(3);
  });
});

describe('the picture at its edges', () => {
  it('is running, not waiting its turn, between two stages', () => {
    const between = kept([FETCH, { id: 'listen', expected: 60, state: 'pending' }, RENDER]);
    const picture = drawProgress(between, after(2));
    expect(picture.phase).toBe('running');
    expect(picture.stage?.id).toBe('listen');
    expect(picture.position).toBe(2);
    expect(picture.share).toBeCloseTo(0.2, 6); // 40 of 200, and nothing moves on its own
    expect(picture.secondsLeft).toBeCloseTo(160, 6);
    expect(drawProgress(between, after(45)).phase).toBe('quiet');
  });

  it('is never whole before the run ends, even when what is left is expected to take no time', () => {
    const picture = drawProgress(kept([FETCH, { id: 'save', expected: 0, state: 'running', fraction: 0.5, elapsed: 3 }]), after(1));
    expect(picture.share).toBe(0.999);
    expect(picture.secondsLeft).toBe(0); // and nothing is divided by the stage's zero
  });

  it('divides nothing by a stage expected to take no time, whether it measures itself or not', () => {
    for (const save of [{ fraction: 0, elapsed: 0 }, { elapsed: 0 }]) {
      const picture = drawProgress(kept([FETCH, { id: 'save', expected: 0, state: 'running', ...save }, RENDER]), after(0));
      expect(picture.share).toBeCloseTo(40 / 140, 6);
      expect(picture.secondsLeft).toBe(100);
    }
  });

  it('takes a stage’s own pace only once it has come a twentieth of the way', () => {
    // 2% after 30 s would be a pace 25 times the plan: too early to believe, so the plan's pace is drawn
    const early = kept([FETCH, { ...LISTEN, fraction: 0.02, elapsed: 30 }, RENDER]);
    expect(drawProgress(early, after(6)).share).toBeCloseTo(0.236, 6); // (40 + 12% of 60) of 200
  });

  it('does not believe a pace more than ten times off the plan, either way', () => {
    const sprint = kept([FETCH, { ...LISTEN, elapsed: 0.001 }, RENDER]);
    expect(drawProgress(sprint, after(0)).secondsLeft).toBeCloseTo(103, 6); // half of 60 at a tenth of the plan, then 100
    const crawl = kept([FETCH, { ...LISTEN, elapsed: 100_000 }, RENDER]);
    expect(drawProgress(crawl, after(0)).secondsLeft).toBeCloseTo(400, 6); // half of 60 at ten times the plan, then 100
  });

  it('keeps a failed run at the highest share it had shown', () => {
    const failed = kept([FETCH, { ...LISTEN, state: 'failed', fraction: 0.25 }, RENDER], 0.5);
    expect(drawProgress(failed, after(9)).share).toBe(0.5);
  });

  it('draws the report as it stands when its time of receipt cannot be read', () => {
    const picture = drawProgress({ ...kept([FETCH, LISTEN, RENDER]), receivedAt: 'not a time' }, after(30));
    expect(picture.share).toBeCloseTo(0.35, 6);
    expect(picture.phase).toBe('running');
    expect(picture.secondsLeft).toBeCloseTo(130, 6);
  });
});

describe('progressViewOf', () => {
  it('shows the bar while a run waits or runs, where it stopped once it failed, and nothing after it succeeded or was cancelled', () => {
    expect(['queued', 'running', 'failed', 'succeeded', 'cancelled'].map(progressViewOf)).toEqual(['bar', 'bar', 'stopped', null, null]);
  });
});

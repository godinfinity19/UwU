import { describe, expect, it } from 'vitest';

import { inLanes, lastAsked, oneAtATime } from './lanes';

/**
 * Work fanned out with a ceiling (ADR-155): every answer comes back in the order it was asked for, never more than
 * the width is under way at once, and a lane takes the next piece the moment it is free. Each piece of work here is
 * a promise the test settles by hand, so the order things happen in is the test's, not a timer's.
 */

type Gate<R> = { readonly started: boolean; readonly open: (answer: R) => void; readonly fail: (why: Error) => void };

/** Work the test lets through one piece at a time, and what has started so far. */
function gated<R>(count: number): { readonly work: (item: number) => Promise<R>; readonly gates: readonly Gate<R>[] } {
  const state = Array.from({ length: count }, () => ({ started: false, open: (_: R): void => undefined, fail: (_: Error): void => undefined }));
  const work = (item: number): Promise<R> =>
    new Promise<R>((resolve, reject) => {
      const gate = state[item];
      if (!gate) throw new Error(`no gate for ${item}`);
      gate.started = true;
      gate.open = resolve;
      gate.fail = reject;
    });
  return { work, gates: state };
}

/** Lets every promise already settled run its continuations. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const started = (gates: readonly { readonly started: boolean }[]): boolean[] => gates.map((gate) => gate.started);

describe('inLanes', () => {
  it('hands back every answer in the order it was asked for, whichever finished first', async () => {
    const { work, gates } = gated<string>(3);
    const answers = inLanes([0, 1, 2], 3, work);
    await settled();
    gates[2]?.open('third');
    gates[0]?.open('first');
    gates[1]?.open('second');
    expect(await answers).toEqual(['first', 'second', 'third']);
  });

  it('never has more than its width under way at once, and takes the next the moment a lane is free', async () => {
    const { work, gates } = gated<number>(4);
    const answers = inLanes([0, 1, 2, 3], 2, work);
    await settled();
    expect(started(gates)).toEqual([true, true, false, false]);

    // the second finishes first: its lane takes the third while the first is still under way
    gates[1]?.open(1);
    await settled();
    expect(started(gates)).toEqual([true, true, true, false]);

    gates[0]?.open(0);
    await settled();
    expect(started(gates)).toEqual([true, true, true, true]);
    gates[2]?.open(2);
    gates[3]?.open(3);
    expect(await answers).toEqual([0, 1, 2, 3]);
  });

  it('answers with nothing for nothing, and starts no lane', async () => {
    const { work, gates } = gated<number>(1);
    expect(await inLanes([], 3, work)).toEqual([]);
    expect(started(gates)).toEqual([false]);
  });

  it('does the work one piece at a time when it is handed a width under one: no piece is left undone', async () => {
    expect(await inLanes([1, 2, 3], 0, async (n) => n * 2)).toEqual([2, 4, 6]);
  });

  it('fails as a whole when a piece of work throws', async () => {
    const { work, gates } = gated<number>(2);
    const answers = inLanes([0, 1], 2, work);
    await settled();
    gates[0]?.fail(new Error('the network'));
    gates[1]?.open(1);
    await expect(answers).rejects.toThrow('the network');
  });
});

describe('oneAtATime', () => {
  it('begins each piece of work once the one before it has ended, and hands each its own answer', async () => {
    const { work, gates } = gated<string>(3);
    const inTurn = oneAtATime();
    const answers = [0, 1, 2].map((item) => inTurn(() => work(item)));
    await settled();
    expect(started(gates)).toEqual([true, false, false]);
    gates[0]?.open('first');
    expect(await answers[0]).toBe('first');
    await settled();
    expect(started(gates)).toEqual([true, true, false]);
    // one that fails tells its own asker alone, and holds nobody
    gates[1]?.fail(new Error('no'));
    await expect(answers[1]).rejects.toThrow('no');
    await settled();
    gates[2]?.open('third');
    expect(await answers[2]).toBe('third');
  });
});

describe('lastAsked', () => {
  it('hands on the answer of the last ask alone, whichever comes back first', async () => {
    const { work, gates } = gated<string>(3);
    const latest = lastAsked();
    const older = latest(() => work(0));
    const newer = latest(() => work(1));
    gates[1]?.open('newer');
    expect(await newer).toBe('newer');
    // the first ask answers last: what the page shows now is the newer one, and stays
    gates[0]?.open('older');
    expect(await older).toBeNull();
    const again = latest(() => work(2));
    gates[2]?.open('again');
    expect(await again).toBe('again');
  });
});

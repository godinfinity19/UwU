import { describe, expect, it } from 'vitest';

import { REMARK } from '@/lib/templates/daily-report/release-source';
import { DUE, functionWorld, goneSide, managedBench, portableBench, type Bench } from '@/test/report-benches';

/**
 * Backlog F (`NewVisionRust/MASTER-PLAN.md` §7 and §12): "Local test trigger and delivery while management is blocked.
 * Revoked management cannot return." The daily report runs for real from each build's own bytes, against doubles.
 */

const HOUR = 3_600_000;

/** What the product promises whichever way it was delivered: the same tests, asked of both builds. */
function keepsTheContract(name: string, makeBench: () => Promise<Bench>) {
  describe(`the daily report, ${name}`, () => {
    it('sends nothing before its hour, and the day’s report once it has come', async () => {
      const bench = await makeBench();
      expect(await bench.wakeAt(DUE.at - 1)).toEqual({ kind: 'not-due' });
      expect(bench.sink.taken).toEqual([]);
      expect(await bench.wakeAt(DUE.at)).toMatchObject({ kind: 'delivered', repeat: false });
      expect(bench.sink.taken).toMatchObject([{ address: 'desk', text: expect.stringContaining(DUE.day) }]);
    });

    it('keeps the receipt, and sends one report however often it wakes', async () => {
      const bench = await makeBench();
      for (let time = 0; time < 5; time += 1) await bench.wakeAt(DUE.at + time);
      expect(bench.sink.taken).toHaveLength(1);
      expect(await bench.history()).toMatchObject([{ day: DUE.day, state: { kind: 'delivered', receipt: bench.sink.taken[0]!.receipt } }]);
    });

    it('keeps an answer it never heard as unknown, asks after it, and does not send again', async () => {
      const bench = await makeBench();
      bench.sink.mood = 'takes-in-silence';
      expect(await bench.wakeAt(DUE.at)).toMatchObject({ kind: 'unknown' });
      bench.sink.mood = 'takes';
      expect(await bench.wakeAt(DUE.at + HOUR)).toMatchObject({ kind: 'delivered', repeat: true });
      expect(bench.sink.taken).toHaveLength(1);
    });

    it('reports the day whatever became of the company’s function', async () => {
      const bench = await makeBench();
      await bench.remark('remark-01');
      expect(await bench.wakeAt(DUE.at)).toMatchObject({ kind: 'delivered' });
    });
  });
}

keepsTheContract('run by the company', () => managedBench());
keepsTheContract('handed over', () => portableBench());

it('is one release either way: a run of both builds is kept under one id', async () => {
  const [managed, copy] = [await managedBench(), await portableBench()];
  for (const bench of [managed, copy]) await bench.wakeAt(DUE.at);
  const [[ran], [ranAsCopy]] = [await managed.history(), await copy.history()];
  expect(ran?.release).toMatch(/^[0-9a-f]{64}$/);
  expect(ranAsCopy?.release).toBe(ran?.release);
});

describe('a portable copy', () => {
  it('wakes, delivers and keeps its receipt with every port of the company refusing, and never asks one', async () => {
    const { side, asked } = goneSide();
    const bench = await portableBench({ company: side });
    expect(await bench.wakeAt(DUE.at)).toMatchObject({ kind: 'delivered', run: { state: { kind: 'delivered' } } });
    expect(await bench.history()).toHaveLength(1);
    expect(asked()).toBe(0);
  });

  it('says exactly which function it has not and why, and reports on', async () => {
    const bench = await portableBench();
    expect(await bench.remark('remark-01')).toEqual({ kind: 'unavailable', fn: REMARK, why: 'function-not-connected' });
    expect(await bench.wakeAt(DUE.at)).toMatchObject({ kind: 'delivered' });
  });

  it('says so of a connected function that is switched off, and nothing is run for it', async () => {
    const vault = functionWorld(true);
    const bench = await portableBench({ vault });
    expect(await bench.remark('remark-01')).toEqual({ kind: 'unavailable', fn: REMARK, why: 'disabled' });
    expect(vault.asked).toEqual([]);
    expect(await bench.wakeAt(DUE.at)).toMatchObject({ kind: 'delivered' });
  });

  it('may have a connection of its own to the function, with the company’s side as gone as before', async () => {
    const { side, asked } = goneSide();
    const bench = await portableBench({ company: side, vault: functionWorld() });
    expect(await bench.remark('remark-01')).toMatchObject({ kind: 'answered', output: { label: 'calm' } });
    expect(asked()).toBe(0);
  });
});

describe('a managed install whose identity was revoked', () => {
  it('cannot run again, for a new day or an old one, and does not turn to the customer’s own side', async () => {
    const bench = await managedBench();
    await bench.wakeAt(DUE.at);
    bench.identity.revoked = true;
    for (const now of [DUE.at, DUE.at + HOUR, DUE.at + 24 * HOUR]) expect(await bench.wakeAt(now)).toEqual({ kind: 'no-leave' });
    expect(bench.sink.taken).toHaveLength(1);
    expect(bench.unused.taken).toEqual([]);
  });

  it('keeps the function its consumer has a right to, and only that: the two rights end apart', async () => {
    const vault = functionWorld();
    const bench = await managedBench(vault);
    bench.identity.revoked = true;
    expect(await bench.remark('remark-01')).toMatchObject({ kind: 'answered', charged: 2 });
    expect(await bench.remark('remark-01')).toMatchObject({ kind: 'answered' });
    expect(vault.asked).toHaveLength(1);
    expect(await bench.wakeAt(DUE.at)).toEqual({ kind: 'no-leave' });
  });
});

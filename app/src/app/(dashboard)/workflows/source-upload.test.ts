import { describe, expect, it } from 'vitest';

import { ArchiveError, listArchive } from '@/lib/archive';
import { entryBytes } from '@/lib/takeout/entry-bytes';
import { STRETCH_MAX_BYTES } from '@/lib/templates/content-repost/source-file';
import { zipOf } from '@/test/zip-builder';

import { MOST_TRIES, uploadSource, waitBefore, type Held, type SourceWay, type WayAnswer } from './source-upload';

const MIB = 1024 * 1024;

/**
 * A run's route as the page meets it: it keeps what it is sent where it goes, as the media service does
 * (`intake.py`), and a test makes it fail as a way across the internet does.
 */
class Run {
  held = new Uint8Array(0);
  total: number | null = null;
  readonly sent: number[] = [];
  /** answers forced on the next calls, in order, before the route answers by itself */
  readonly forced: Array<WayAnswer | 'throw'> = [];

  constructor(readonly room = Infinity) {}

  way(): SourceWay {
    return {
      ask: async () => this.answerOr(() => ({ status: 200, received: this.state() })),
      send: async (offset, total, bytes) => this.answerOr(async () => this.take(offset, total, new Uint8Array(await bytes.arrayBuffer()))),
    };
  }

  private async answerOr(own: () => WayAnswer | Promise<WayAnswer>): Promise<WayAnswer> {
    const next = this.forced.shift();
    if (next === 'throw') throw new TypeError('Failed to fetch');
    return next ?? own();
  }

  private state(): Held | null {
    return this.total === null ? null : { received: this.held.length, total: this.total, complete: this.held.length === this.total };
  }

  private take(offset: number, total: number, bytes: Uint8Array): WayAnswer {
    this.sent.push(offset);
    if (this.total === null && total > this.room) return { status: 507 };
    if (this.total !== null && this.total !== total) return { status: 409 };
    if (offset > this.held.length) return { status: 409 };
    if (offset + bytes.length > this.held.length) {
      const grown = new Uint8Array(offset + bytes.length);
      grown.set(this.held.subarray(0, offset));
      grown.set(bytes, offset);
      this.held = grown;
    }
    this.total = total;
    return { status: 200, received: this.state() };
  }
}

const fileOf = (size: number): Blob => {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 7) % 251;
  return new Blob([bytes]);
};
const sameBytes = async (run: Run, file: Blob): Promise<boolean> => Buffer.from(run.held).equals(Buffer.from(await file.arrayBuffer()));
const noWait = { sleep: async () => undefined, random: () => 0.5 };

describe('sending a run’s own file from the page (ADR-173)', () => {
  it('sends a file in stretches, each where the last ended, and says how much is in as it goes', async () => {
    const run = new Run();
    const file = fileOf(STRETCH_MAX_BYTES * 2 + 5);
    const seen: number[] = [];
    expect(await uploadSource(file, run.way(), { ...noWait, onProgress: (received) => seen.push(received) })).toEqual({ ok: true });
    expect(run.sent).toEqual([0, STRETCH_MAX_BYTES, STRETCH_MAX_BYTES * 2]);
    expect(seen).toEqual([0, STRETCH_MAX_BYTES, STRETCH_MAX_BYTES * 2, file.size]);
    expect(await sameBytes(run, file)).toBe(true);
  }, 20_000);

  it('goes on after a cut from what the run holds, and sends nothing the run has twice', async () => {
    const run = new Run();
    const file = fileOf(STRETCH_MAX_BYTES * 3);
    run.forced.push({ status: 200, received: null }, { status: 200, received: { received: 0, total: file.size, complete: false } });
    // the second stretch's answer is lost on the way back: the run kept it, and says so when it is asked
    const way = run.way();
    let calls = 0;
    const cut: SourceWay = {
      ask: way.ask,
      send: async (offset, total, bytes) => {
        calls += 1;
        const answer = await way.send(offset, total, bytes);
        if (calls === 2) throw new TypeError('network connection was lost');
        return answer;
      },
    };
    run.forced.length = 0;
    expect(await uploadSource(file, cut, noWait)).toEqual({ ok: true });
    expect(run.sent).toEqual([0, STRETCH_MAX_BYTES, STRETCH_MAX_BYTES, STRETCH_MAX_BYTES * 2]);
    expect(await sameBytes(run, file)).toBe(true);
  }, 20_000);

  it('picks up a file picked again after the page was closed, from where the run stopped', async () => {
    const run = new Run();
    const file = fileOf(STRETCH_MAX_BYTES + 10);
    run.held = new Uint8Array(await file.slice(0, STRETCH_MAX_BYTES).arrayBuffer());
    run.total = file.size;
    expect(await uploadSource(file, run.way(), noWait)).toEqual({ ok: true });
    expect(run.sent).toEqual([STRETCH_MAX_BYTES]);
    expect(await sameBytes(run, file)).toBe(true);
  }, 20_000);

  it('is sent back to what the run holds when a stretch is not where the run is (409)', async () => {
    const run = new Run();
    const file = fileOf(20);
    run.held = (await file.arrayBuffer().then((b) => new Uint8Array(b))).slice(0, 12);
    run.total = 20;
    run.forced.push({ status: 200, received: { received: 0, total: 20, complete: false } });
    expect(await uploadSource(file, run.way(), noWait)).toEqual({ ok: true });
    expect(run.sent).toEqual([0]);
  });

  it('stops for a run that holds part of another file, without sending a byte', async () => {
    const run = new Run();
    run.total = 99;
    run.held = new Uint8Array(10);
    expect(await uploadSource(fileOf(20), run.way(), noWait)).toEqual({ ok: false, stop: 'other-file' });
    expect(run.sent).toEqual([]);
  });

  it('stops for a server with no room for the file', async () => {
    expect(await uploadSource(fileOf(20), new Run(10).way(), noWait)).toEqual({ ok: false, stop: 'no-room' });
  });

  it('tries a call again while what stopped it may pass, waiting longer each time and as long as Retry-After asks', async () => {
    const run = new Run();
    const waits: number[] = [];
    run.forced.push('throw', { status: 503 }, { status: 429, retryAfterSeconds: 30 });
    expect(await uploadSource(fileOf(20), run.way(), { sleep: async (ms) => void waits.push(ms), random: () => 0.5 })).toEqual({ ok: true });
    expect(waits).toEqual([900, 1800, 30_000]);
  });

  it('gives up after MOST_TRIES in a row, and when the run keeps refusing the same place', async () => {
    const down = new Run();
    down.forced.push(...Array.from({ length: MOST_TRIES }, () => 'throw' as const));
    expect(await uploadSource(fileOf(20), down.way(), noWait)).toEqual({ ok: false, stop: 'unreachable' });
    const stuck = new Run();
    const way = stuck.way();
    expect(await uploadSource(fileOf(20), { ask: way.ask, send: async () => ({ status: 409 }) }, noWait)).toEqual({ ok: false, stop: 'refused' });
  });

  it('stops when the person stops it', async () => {
    const stopped = new AbortController();
    stopped.abort();
    expect(await uploadSource(fileOf(20), new Run().way(), { ...noWait, signal: stopped.signal })).toEqual({ ok: false, stop: 'stopped' });
  });

  it('waits a second, then twice as long each time, up to a minute, with a fifth of it at random', () => {
    expect(waitBefore(1, null, () => 1)).toBe(1000);
    expect(waitBefore(1, null, () => 0)).toBe(800);
    expect(waitBefore(3, null, () => 1)).toBe(4000);
    expect(waitBefore(12, null, () => 1)).toBe(60_000);
    expect(waitBefore(1, 120, () => 1)).toBe(120_000);
  });

  it('sends a file of 2 GB as 256 stretches', () => {
    expect(Math.ceil((2048 * MIB) / STRETCH_MAX_BYTES)).toBe(256);
  });
});

/**
 * A connection that brings `bytesPerSecond`, to a server that gives a stretch three minutes to come whole
 * (`app/origin/times.ts`): the way of a run, the clock that goes on while a stretch is on it, and what each try carried.
 * The end of one that took longer is an answer, or no more than a connection that breaks.
 */
function overSlowLine(run: Run, bytesPerSecond: () => number, end: 'answer' | 'break' = 'answer') {
  const SERVER_WAITS_MS = 180_000;
  const way = run.way();
  const carried: number[] = [];
  let clock = 0;
  const slow: SourceWay = {
    ask: way.ask,
    send: async (offset, total, bytes) => {
      carried.push(bytes.size / MIB);
      const needs = (bytes.size / bytesPerSecond()) * 1000;
      clock += Math.min(needs, SERVER_WAITS_MS);
      if (needs <= SERVER_WAITS_MS) return way.send(offset, total, bytes);
      if (end === 'break') throw new TypeError('Failed to fetch');
      return { status: 503, retryAfterSeconds: 60 };
    },
  };
  return { way: slow, carried, options: { ...noWait, now: () => clock } };
}

describe('a connection too slow for a whole stretch in the time the server gives one', () => {
  it.each(['answer', 'break'] as const)('is sent smaller ones from there on, and the file comes in whole (%s)', async (end) => {
    const run = new Run();
    const file = fileOf(STRETCH_MAX_BYTES + 5);
    // 0.2 Mbit/s: 8 MiB take five minutes and a half
    const { way, carried, options } = overSlowLine(run, () => 25_000, end);

    await expect(uploadSource(file, way, options)).resolves.toEqual({ ok: true });

    expect(carried.slice(0, -1)).toEqual([8, 4, 4]);
    expect(await sameBytes(run, file)).toBe(true);
  }, 20_000);

  it('is sent larger ones again once it is quick', async () => {
    const run = new Run();
    const { way, carried, options } = overSlowLine(run, () => (run.held.length === 0 ? 15_000 : 5_000_000));

    await expect(uploadSource(fileOf(STRETCH_MAX_BYTES * 3), way, options)).resolves.toEqual({ ok: true });

    // the first of 2 came through and took more than two minutes, so the next is no larger
    expect(carried).toEqual([8, 4, 2, 2, 4, 8, 8]);
  }, 20_000);

  it('is sent a smaller one at the first cut, however many came through quickly before', async () => {
    const run = new Run();
    const { way, carried, options } = overSlowLine(run, () => (run.held.length < STRETCH_MAX_BYTES * 3 ? 5_000_000 : 25_000));

    await expect(uploadSource(fileOf(STRETCH_MAX_BYTES * 4), way, options)).resolves.toEqual({ ok: true });

    expect(carried).toEqual([8, 8, 8, 8, 4, 4]);
  }, 20_000);

  it('is sent none under a mebibyte, and is given up after as many tries as any other', async () => {
    const { way, carried, options } = overSlowLine(new Run(), () => 1_000);

    await expect(uploadSource(fileOf(STRETCH_MAX_BYTES), way, options)).resolves.toEqual({ ok: false, stop: 'unreachable' });

    expect(carried).toEqual([8, 4, 2, ...Array.from({ length: MOST_TRIES - 3 }, () => 1)]);
  }, 20_000);

  it('is not what a stretch met that was turned away at once: the same is sent again', async () => {
    const run = new Run();
    const { way, carried, options } = overSlowLine(run, () => 5_000_000);
    run.forced.push({ status: 200, received: null }, { status: 503 }, 'throw');

    await expect(uploadSource(fileOf(STRETCH_MAX_BYTES), way, options)).resolves.toEqual({ ok: true });

    expect(carried).toEqual([8, 8, 8]);
  }, 20_000);
});

describe('uploadSource of a video that is unpacked as it goes', () => {
  const noWait = { sleep: async () => {} };

  it('asks for each piece once, and sends that piece again when it was lost', async () => {
    const file = fileOf(STRETCH_MAX_BYTES + 5);
    const asked: number[] = [];
    const bytes = { size: file.size, slice: async (from: number, to: number) => (asked.push(from), file.slice(from, to)) };
    const run = new Run();
    run.forced.push({ status: 200, received: null }, 'throw');

    await expect(uploadSource(bytes, run.way(), noWait)).resolves.toEqual({ ok: true });

    expect(asked).toEqual([0, STRETCH_MAX_BYTES]);
    expect(await sameBytes(run, file)).toBe(true);
  });

  it('goes back into a deflated video when the run holds less than it said, and the file comes in whole', async () => {
    const video = new Uint8Array(await fileOf(2 * STRETCH_MAX_BYTES + 5).arrayBuffer());
    const source = zipOf([{ name: 'a.mp4', bytes: video, deflate: true }]);
    const listing = await listArchive(source);
    if (!listing.ok) throw listing.error;
    const run = new Run();
    const way = run.way();
    const lossy: SourceWay = {
      ask: way.ask,
      send: (offset, total, bytes) => {
        // the disk lost the end of what came in before the second stretch
        if (run.sent.length === 1) run.held = run.held.slice(0, 1_000_003);
        return way.send(offset, total, bytes);
      },
    };

    await expect(uploadSource(entryBytes(source, listing.entries[0]!), lossy, noWait)).resolves.toEqual({ ok: true });

    expect(run.sent.slice(0, 3)).toEqual([0, STRETCH_MAX_BYTES, 1_000_003]);
    expect(await sameBytes(run, new Blob([video]))).toBe(true);
  });

  it('never completes when a piece cannot be read', async () => {
    const file = fileOf(STRETCH_MAX_BYTES + 5);
    const bytes = { size: file.size, slice: async (from: number, to: number) => (from === 0 ? file.slice(from, to) : Promise.reject(new ArchiveError('wrong-checksum', 'not the listed one'))) };
    const run = new Run();

    await expect(uploadSource(bytes, run.way(), noWait)).resolves.toEqual({ ok: false, stop: 'damaged' });

    expect(run.held.length).toBe(STRETCH_MAX_BYTES);
  });

  it('calls a file the computer stops giving unreadable, not damaged', async () => {
    const run = new Run();
    const bytes = { size: 5, slice: () => Promise.reject(new ArchiveError('unreadable', 'the disk went away')) };

    await expect(uploadSource(bytes, run.way(), noWait)).resolves.toEqual({ ok: false, stop: 'unreadable' });
  });
});

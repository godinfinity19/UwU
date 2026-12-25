import { afterEach, describe, expect, it, vi } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { ArchiveError, type ArchiveProblem } from '@/lib/archive';

import type { UploadEnd } from '@/lib/uploads/source-upload';
import { alone, insisted, pull, type PullStep, type PullVideo } from './pull';

const video = (key: string, runId: string | null = null): PullVideo => ({
  key,
  runId,
  again: false,
  video: { from: 'file', videoId: key, accountId: 'account-1', file: { name: `${key}.mp4`, sizeBytes: 5, durationMs: null } },
  bytes: { size: 5, slice: () => new Blob(['bytes']), check: async () => undefined, close: vi.fn() },
});

/** The pull's two doors, writing down what happened in order. */
function ports(ends: Partial<Record<string, UploadEnd>> = {}) {
  const said: string[] = [];
  return {
    said,
    start: vi.fn(async (one: PullVideo) => {
      said.push(`start ${one.key}`);
      return ok({ runId: `run-${one.key}` });
    }),
    upload: vi.fn(async (runId: string) => {
      said.push(`send ${runId}`);
      await Promise.resolve();
      said.push(`sent ${runId}`);
      return ends[runId] ?? ({ ok: true } as const);
    }),
  };
}

const steps = () => {
  const seen: [string, PullStep, string | null][] = [];
  return { seen, onStep: (key: string, step: PullStep, runId: string | null) => void seen.push([key, step, runId]) };
};

describe('pull', () => {
  it('makes a run of each video and sends one at a time, letting each go once sent', async () => {
    const doors = ports();
    const videos = [video('a'), video('b')];

    expect(await pull(videos, doors, steps().onStep)).toBeNull();

    expect(doors.said).toEqual(['start a', 'send run-a', 'sent run-a', 'start b', 'send run-b', 'sent run-b']);
    for (const one of videos) expect(one.bytes.close).toHaveBeenCalled();
  });

  it('sends a video that already has its run to that run, and starts nothing', async () => {
    const doors = ports();

    await pull([video('a', 'run-before')], doors, steps().onStep);

    expect(doors.start).not.toHaveBeenCalled();
    expect(doors.upload).toHaveBeenCalledWith('run-before', expect.objectContaining({ name: 'a.mp4', size: 5 }));
  });

  it('pauses with the server’s reason when there is no room, keeping the run it made', async () => {
    const { seen, onStep } = steps();
    const doors = ports({ 'run-a': { ok: false, stop: 'no-room' } });

    expect(await pull([video('a'), video('b')], doors, onStep)).toEqual({ key: 'a', stop: 'no-room' });

    expect(doors.start).toHaveBeenCalledOnce();
    expect(seen.at(-1)).toEqual(['a', 'waiting', 'run-a']);
  });

  it('pauses on a refused start, with what was refused', async () => {
    const doors = ports();
    doors.start.mockResolvedValueOnce(fail('clips.err.engine') as never);

    expect(await pull([video('a'), video('b')], doors, steps().onStep)).toEqual({ key: 'a', failure: fail('clips.err.engine') });
    expect(doors.upload).not.toHaveBeenCalled();
  });

  it('starts a video anyway once the person says so, the others as they were', async () => {
    const doors = ports();
    await pull(insisted([video('a'), video('b')], 'a'), doors, steps().onStep);

    expect(doors.start.mock.calls.map(([one]) => [one.key, one.again])).toEqual([['a', true], ['b', false]]);
  });

  it('says a start that never got an answer', async () => {
    const doors = ports();
    doors.start.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    expect(await pull([video('a')], doors, steps().onStep)).toEqual({ key: 'a', failure: fail('clips.err.engine') });
  });

  it.each(['damaged', 'other-file'] as const)('leaves a video that is %s and goes on to the next', async (stop) => {
    const { seen, onStep } = steps();
    const doors = ports({ 'run-a': { ok: false, stop } });

    expect(await pull([video('a'), video('b')], doors, onStep)).toBeNull();

    expect(seen).toContainEqual(['a', stop, 'run-a']);
    expect(seen).toContainEqual(['b', 'sent', 'run-b']);
  });

  it.each(['takeout.err.already', 'clips.err.alreadyRunning'] as const)('leaves a video a run was started for meanwhile (%s) and goes on', async (key) => {
    const { seen, onStep } = steps();
    const doors = ports();
    doors.start.mockResolvedValueOnce(fail(key) as never);

    expect(await pull([video('a'), video('b')], doors, onStep)).toBeNull();

    expect(seen).toContainEqual(['a', 'already', null]);
    expect(seen).toContainEqual(['b', 'sent', 'run-b']);
  });

  const unreadable = (key: string, problem: ArchiveProblem): PullVideo => {
    const one = video(key);
    return { ...one, bytes: { ...one.bytes, check: () => Promise.reject(new ArchiveError(problem, 'no')) } };
  };

  it('makes no run for a video the computer will not let it read, and says why', async () => {
    const doors = ports();
    const first = unreadable('a', 'unreadable');

    expect(await pull([first, video('b')], doors, steps().onStep)).toEqual({ key: 'a', failure: fail('takeout.bad.unreadable') });

    expect(doors.start).not.toHaveBeenCalled();
    expect(first.bytes.close).toHaveBeenCalled();
  });

  it('makes no run for a damaged video, and goes on', async () => {
    const { seen, onStep } = steps();
    const doors = ports();

    expect(await pull([unreadable('a', 'damaged-data'), video('b')], doors, onStep)).toBeNull();

    expect(seen).toContainEqual(['a', 'damaged', null]);
    expect(doors.start).toHaveBeenCalledOnce();
  });

  it('sends nothing of a damaged video to a run that waits for it, so a sound download can still be that run’s file', async () => {
    const doors = ports();

    await pull([{ ...unreadable('a', 'wrong-checksum'), runId: 'run-before' }], doors, steps().onStep);

    expect(doors.upload).not.toHaveBeenCalled();
  });

  it('pauses on a file that can no longer be read half way, and never calls it damaged', async () => {
    const doors = ports({ 'run-a': { ok: false, stop: 'unreadable' } });

    expect(await pull([video('a'), video('b')], doors, steps().onStep)).toEqual({ key: 'a', stop: 'unreadable' });
  });

  it('makes no run once it is told to stop while a video is checked', async () => {
    const control = new AbortController();
    const doors = ports();
    const one = video('a');

    expect(await pull([{ ...one, bytes: { ...one.bytes, check: async () => control.abort() } }], doors, steps().onStep, control.signal)).toBeNull();

    expect(doors.start).not.toHaveBeenCalled();
  });

  it('says a page from an earlier build has to be loaded again', async () => {
    const doors = ports();
    doors.start.mockRejectedValueOnce(Object.assign(new Error('Loading chunk 9 failed.'), { name: 'ChunkLoadError' }));

    expect(await pull([video('a')], doors, steps().onStep)).toEqual({ key: 'a', failure: fail('err.stale.body') });
  });

  it('starts nothing more once it is told to stop', async () => {
    const control = new AbortController();
    const doors = ports();
    doors.upload.mockImplementationOnce(async () => {
      control.abort();
      return { ok: true } as const;
    });

    await pull([video('a'), video('b')], doors, steps().onStep, control.signal);

    expect(doors.start).toHaveBeenCalledOnce();
  });
});

describe('alone', () => {
  afterEach(() => vi.unstubAllGlobals());

  const locks = (free: boolean) => ({ request: vi.fn(async (_: string, __: unknown, held: (lock: object | null) => Promise<boolean>) => held(free ? {} : null)) });

  it('runs the work while no other tab is pulling, and not otherwise', async () => {
    const work = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { locks: locks(false) });

    expect(await alone(work)).toBe(false);
    expect(work).not.toHaveBeenCalled();

    vi.stubGlobal('navigator', { locks: locks(true) });
    expect(await alone(work)).toBe(true);
    expect(work).toHaveBeenCalledOnce();
  });

  it('runs the work in a browser with no locks', async () => {
    const work = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', {});

    expect(await alone(work)).toBe(true);
    expect(work).toHaveBeenCalledOnce();
  });
});

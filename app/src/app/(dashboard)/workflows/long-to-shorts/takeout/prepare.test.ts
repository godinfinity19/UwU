import { describe, expect, it, vi } from 'vitest';

import { fail, ok, type ActionResult } from '@/lib/action-result';
import type { ChannelVideo, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';
import { videoBytes, zipOf } from '@/test/zip-builder';
import type { WorkflowRun } from '@/lib/workspace/types';

import { prepare, waitingRunAmong, type PrepareStep } from './prepare';

async function archive(files: Record<string, number>): Promise<File> {
  const source = zipOf(Object.entries(files).map(([name, size]) => ({ name: `Takeout/YouTube/${name}`, bytes: videoBytes(size), deflate: true })));
  return new File([await source.read(0, source.length)], 'takeout-20261222T101010Z-001.zip');
}

const channel = (videoId: string, sizeBytes: number, runId: string | null = null): ChannelVideo => ({
  videoId,
  accountId: 'account-1',
  title: `Title ${videoId}`,
  picture: null,
  sizeBytes,
  durationMs: 60_000,
  runId,
});

type Walk = (cursor: WalkCursor | null) => Promise<ActionResult<WalkAnswer>>;

const onePage = (...videos: ChannelVideo[]): Walk => async () => ok({ videos, cursor: null });

/** The doors, with the runs that wait for a file. */
const doors = (walk: Walk, ...waiting: string[]) => ({
  walk: vi.fn(walk),
  waitingRun: vi.fn(async ({ runId }: ChannelVideo) => (runId !== null && waiting.includes(runId) ? runId : null)),
  sleep: vi.fn(async () => undefined),
});

const said = () => {
  const steps: PrepareStep[] = [];
  return { steps, say: (step: PrepareStep) => void steps.push(step) };
};

describe('prepare', () => {
  it('sorts the archive’s videos by what the channel and their runs say, walking the channel once', async () => {
    const file = await archive({ 'new.mp4': 100, 'waiting.mp4': 200, 'made.mp4': 300, 'other.mp4': 400 });
    const pages: WalkAnswer[] = [
      { videos: [channel('new', 100), channel('waiting', 200, 'run-waiting')], cursor: { channel: 0, after: 'a' } },
      { videos: [channel('made', 300, 'run-made')], cursor: null },
    ];
    const ports = doors(async (cursor) => ok(pages[cursor ? 1 : 0]!), 'run-waiting');
    const { steps, say } = said();

    const result = await prepare([file], ports, say);

    expect(result.ok && result.rows.map((row) => [row.name, row.group, row.video?.videoId ?? null, row.runId])).toEqual([
      ['new.mp4', 'ready', 'new', null],
      ['waiting.mp4', 'waiting', 'waiting', 'run-waiting'],
      ['made.mp4', 'started', 'made', null],
      ['other.mp4', 'unmatched', null, null],
    ]);
    expect(ports.walk).toHaveBeenCalledTimes(2);
    expect(steps).toEqual(['reading', 'checking', 'matching']);
  });

  it.each([
    ['matching', 'Title a.mp4'],
    ['asking after the runs', 'a.mp4'],
  ])('reads and asks nothing more once the window is gone while %s', async (_, name) => {
    const control = new AbortController();
    const ports = doors(onePage(channel('a', 100)));

    // the first file is matched by its size alone; one named after a title has its length read
    const file = await archive({ [name]: name === 'a.mp4' ? 100 : 120 });
    const reads = vi.spyOn(file, 'slice');
    let before = 0;
    const stop = (step: PrepareStep): void => {
      if (step !== 'matching') return;
      before = reads.mock.calls.length;
      control.abort();
    };
    await prepare([file], ports, stop, control.signal);

    expect(reads).toHaveBeenCalledTimes(before);
    expect(ports.waitingRun).not.toHaveBeenCalled();
  });

  it('stops walking and unpacking once the window that asked is gone', async () => {
    const control = new AbortController();
    const ports = doors(async () => {
      control.abort();
      return ok({ videos: [channel('a', 100)], cursor: { channel: 0, after: 'a' } });
    });

    await prepare([await archive({ 'a.mp4': 100 })], ports, () => undefined, control.signal);

    expect(ports.walk).toHaveBeenCalledOnce();
    expect(ports.waitingRun).not.toHaveBeenCalled();
  });

  it('does not ask the channel about an archive that cannot be read', async () => {
    const ports = doors(onePage());

    const result = await prepare([new File([videoBytes(5000)], 'x.mp4')], ports, () => undefined);

    expect(result).toMatchObject({ ok: false, key: 'takeout.bad.notZip', fileName: 'x.mp4' });
    expect(ports.walk).not.toHaveBeenCalled();
  });

  it('waits while another request reads the channel, and gives up after a while', async () => {
    const busy = ok<WalkAnswer>({ videos: [], cursor: { channel: 0, after: null }, busy: true });
    const patient = doors(vi.fn<Walk>().mockResolvedValueOnce(busy).mockResolvedValue(ok({ videos: [channel('a', 100)], cursor: null })));
    const file = await archive({ 'a.mp4': 100 });

    expect(await prepare([file], patient, () => undefined)).toMatchObject({ ok: true });
    expect(patient.sleep).toHaveBeenCalledOnce();

    const stuck = doors(async () => busy);
    expect(await prepare([file], stuck, () => undefined)).toMatchObject({ ok: false, key: 'takeout.err.busy' });
    expect(stuck.walk.mock.calls.length).toBeLessThan(40);
  });

  it.each([
    ['says what the server refused', async () => fail('clips.err.connectChannel'), 'clips.err.connectChannel'],
    ['says the channel could not be checked when no answer comes', async () => Promise.reject(new TypeError('Failed to fetch')), 'takeout.err.unreachable'],
  ] as const)('%s', async (_, walk, key) => {
    const result = await prepare([await archive({ 'a.mp4': 100 })], doors(walk as Walk), () => undefined);

    expect(result).toMatchObject({ ok: false, key });
  });
});

describe('the run that waits for a file', () => {
  const run = (id: string, videoId: string, over: Partial<WorkflowRun> = {}, sizeBytes = 100): WorkflowRun =>
    ({ id, status: 'queued', request: { v: 1, videoId, file: { name: 'a.mp4', sizeBytes } }, progress: null, ...over }) as WorkflowRun;
  const none: ReadonlySet<string> = new Set();
  const asked = (answer: 'yes' | 'no' | 'unreachable' = 'yes') => vi.fn(async (_runId: string) => answer);

  it('is asked about only where the page’s own record leaves it open', async () => {
    const ask = asked();
    const find = waitingRunAmong([run('over', 'a', { status: 'succeeded' }), run('open', 'b')], none, ask);

    expect(await find(channel('a', 100, 'over'), 100)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(await find(channel('b', 100, 'open'), 100)).toBe('open');
    // one the page does not hold is asked about: it may be older than what the page holds
    expect(await find(channel('c', 100, 'unheard-of'), 100)).toBe('unheard-of');
    expect(ask.mock.calls).toEqual([['open'], ['unheard-of']]);
  });

  it('is found when it is a second run of the video, which the channel’s list never names', async () => {
    const find = waitingRunAmong([run('second', 'a'), run('first', 'a', { status: 'succeeded' })], none, asked());

    expect(await find(channel('a', 100, 'first'), 100)).toBe('second');
  });

  it('is none for a file of another size than the run was started on: its server would refuse it', async () => {
    const find = waitingRunAmong([run('studio', 'a', {}, 90)], none, asked());

    expect(await find(channel('a', 100, 'studio'), 100)).toBeNull();
  });

  it('is none while this tab is already sending that run its file', async () => {
    const find = waitingRunAmong([run('going', 'a')], new Set(['going']), asked());

    expect(await find(channel('a', 100, 'going'), 100)).toBeNull();
  });

  it('is none when nobody can say it waits', async () => {
    expect(await waitingRunAmong([run('open', 'a')], none, asked('unreachable'))(channel('a', 100, 'open'), 100)).toBeNull();
  });
});

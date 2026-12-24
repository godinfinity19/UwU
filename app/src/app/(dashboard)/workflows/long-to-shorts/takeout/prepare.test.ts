import { describe, expect, it, vi } from 'vitest';

import { fail, ok, type ActionResult } from '@/lib/action-result';
import type { ChannelVideo, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';
import { videoBytes, zipOf } from '@/test/zip-builder';
import type { WorkflowRun } from '@/lib/workspace/types';

import { askWhereOpen, prepare, type PrepareStep } from './prepare';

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

const doors = (walk: Walk, needs: Record<string, 'yes' | 'no' | 'unreachable'> = {}) => ({
  walk: vi.fn(walk),
  needs: vi.fn(async (runId: string) => needs[runId] ?? 'no'),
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
    const ports = doors(async (cursor) => ok(pages[cursor ? 1 : 0]!), { 'run-waiting': 'yes' });
    const { steps, say } = said();

    const result = await prepare([file], ports, say);

    expect(result.ok && result.rows.map((row) => [row.name, row.group, row.video?.videoId ?? null])).toEqual([
      ['new.mp4', 'ready', 'new'],
      ['waiting.mp4', 'waiting', 'waiting'],
      ['made.mp4', 'started', 'made'],
      ['other.mp4', 'unmatched', null],
    ]);
    expect(ports.walk).toHaveBeenCalledTimes(2);
    expect(ports.needs.mock.calls.flat().sort()).toEqual(['run-made', 'run-waiting']);
    expect(steps).toEqual(['reading', 'checking', 'matching']);
  });

  it('calls a run whose need cannot be asked started, never waiting', async () => {
    const result = await prepare([await archive({ 'a.mp4': 100 })], doors(onePage(channel('a', 100, 'run-a')), { 'run-a': 'unreachable' }), () => undefined);

    expect(result.ok && result.rows[0]?.group).toBe('started');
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

describe('asking whether a run still waits for its file', () => {
  const run = (id: string, over: Partial<WorkflowRun>): WorkflowRun =>
    ({ id, status: 'queued', request: { v: 1, file: { name: 'a.mp4' } }, progress: null, ...over }) as WorkflowRun;

  it('asks the server only where the page’s own record leaves it open', async () => {
    const ask = vi.fn(async () => 'yes' as const);
    const needs = askWhereOpen([run('over', { status: 'succeeded' }), run('open', {})], ask);

    expect(await needs('over')).toBe('no');
    expect(ask).not.toHaveBeenCalled();
    expect(await needs('open')).toBe('yes');
    // one the page does not hold is asked about: it may be older than what the page holds
    expect(await needs('unheard-of')).toBe('yes');
    expect(ask.mock.calls).toEqual([['open'], ['unheard-of']]);
  });
});

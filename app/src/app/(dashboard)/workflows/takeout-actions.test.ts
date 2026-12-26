import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { fakeRooms } from '@/test/fake-rooms';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/** The archive way's two actions at their seam: each asks for itself whether the way is open for the workspace. */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const VIDEO = { from: 'file', videoId: 'abc123def45', accountId: '33333333-3333-4333-8333-333333333333', file: { name: 'a.mp4', sizeBytes: 5, durationMs: null } } as const;
const CHOICES = { quality: 'max', count: 3, destinations: [] } as const;

const host = vi.hoisted(() => ({ open: true, db: null as unknown, walk: vi.fn(), start: vi.fn(), env: null as Readonly<Record<string, unknown>> | null }));

vi.mock('server-only', () => ({}));
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (!host.env) throw new Error('not running on a Worker');
    return { env: host.env };
  },
}));
vi.mock('@/lib/org/session', () => ({ session: async () => ({ orgId: ORG }) }));
vi.mock('@/lib/templates/content-repost/door-trials', () => ({ isDoorOpenFor: (orgId: string, door: string) => host.open && orgId === ORG && door === 'takeout' }));
vi.mock('@/lib/automation/find-video', () => ({ walkVideos: host.walk }));
vi.mock('./clips-actions', () => ({ startFromVideo: host.start }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(host.db as FakeDatabase, 'admin') }));

const { startFromArchive, walkChannels } = await import('./takeout-actions');

const dbOf = (...rows: unknown[]): FakeDatabase => {
  const db = fakeDatabase();
  db.tables.channel_videos = rows as FakeDatabase['tables'][string];
  return db;
};
const made = (orgId: string, runId: string | null) => ({ org_id: orgId, video_id: VIDEO.videoId, run_id: runId });

beforeEach(() => {
  host.open = true;
  host.env = null;
  _clearRateLimits();
  host.db = dbOf(made(ORG, null), made(OTHER_ORG, 'theirs'));
  host.walk.mockReset().mockResolvedValue({ videos: [], cursor: null });
  host.start.mockReset().mockResolvedValue(ok({ runId: 'run-1' }));
});

describe('the archive way’s actions', () => {
  it('do nothing while the way is shut for the workspace', async () => {
    host.open = false;

    expect(await walkChannels(null)).toEqual(fail('err.invalid'));
    expect(await startFromArchive('install-1', VIDEO, CHOICES, false)).toEqual(fail('err.invalid'));
    expect(host.walk).not.toHaveBeenCalled();
    expect(host.start).not.toHaveBeenCalled();
  });

  it('walk the workspace’s channels from the cursor given', async () => {
    const cursor = { channel: 1, after: null };

    expect(await walkChannels(cursor)).toEqual(ok({ videos: [], cursor: null }));
    expect(host.walk).toHaveBeenCalledWith(ORG, cursor, expect.any(Number));
    expect(await walkChannels({ channel: -1 })).toEqual(fail('err.invalid'));
  });

  it('start a video no run of this workspace was made for', async () => {
    expect(await startFromArchive('install-1', VIDEO, CHOICES, false)).toEqual(ok({ runId: 'run-1' }));
    expect(host.start).toHaveBeenCalledWith('install-1', VIDEO, { ...CHOICES, evenIfRunning: false });
  });

  it('start a video made already only on the person’s own press', async () => {
    host.db = dbOf(made(ORG, 'ours'));

    expect(await startFromArchive('install-1', VIDEO, CHOICES, false)).toEqual(fail('takeout.err.already'));
    expect(host.start).not.toHaveBeenCalled();

    expect(await startFromArchive('install-1', VIDEO, CHOICES, true)).toEqual(ok({ runId: 'run-1' }));
  });

  it('give the start the person’s word for a second run only when they ticked a video made already', async () => {
    await startFromArchive('install-1', VIDEO, CHOICES, true);
    expect(host.start).toHaveBeenLastCalledWith('install-1', VIDEO, { ...CHOICES, evenIfRunning: true });

    // a word slipped into the choices says nothing: the tick is the only one that counts
    await startFromArchive('install-1', VIDEO, { ...CHOICES, evenIfRunning: true }, false);
    expect(host.start).toHaveBeenLastCalledWith('install-1', VIDEO, { ...CHOICES, evenIfRunning: false });
  });

  it('take only a true tick for the person’s word, whatever the browser sends', async () => {
    host.db = dbOf(made(ORG, 'ours'));

    expect(await startFromArchive('install-1', VIDEO, CHOICES, 'yes' as unknown as boolean)).toEqual(fail('takeout.err.already'));
    expect(host.start).not.toHaveBeenCalled();

    host.db = dbOf(made(ORG, null));
    await startFromArchive('install-1', VIDEO, CHOICES, 'yes' as unknown as boolean);
    expect(host.start).toHaveBeenCalledWith('install-1', VIDEO, { ...CHOICES, evenIfRunning: false });
  });

  it('say a video still waits for Google, and start it only on the person’s own word', async () => {
    const db = dbOf({ id: 'row-1', org_id: ORG, video_id: VIDEO.videoId, run_id: null });
    db.tables.automation_jobs = [{ id: 'job-1', org_id: ORG, trigger: 'manual', step: 'start', video_row_id: 'row-1' }];
    host.db = db;

    expect(await startFromArchive('install-1', VIDEO, CHOICES, false)).toEqual(fail('takeout.err.waits'));
    expect(host.start).not.toHaveBeenCalled();

    expect(await startFromArchive('install-1', VIDEO, CHOICES, true)).toEqual(ok({ runId: 'run-1' }));
    expect(host.start).toHaveBeenCalledWith('install-1', VIDEO, { ...CHOICES, evenIfRunning: true });
  });

  it('start nothing while nobody can say whether the video has a run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    (host.db as FakeDatabase).failures.channel_videos = { code: '57014', message: 'timeout' } as never;

    expect(await startFromArchive('install-1', VIDEO, CHOICES, false)).toMatchObject({ ok: false });
    expect(host.start).not.toHaveBeenCalled();
  });

  it('refuse a walk that never ends, counted once for the workspace whichever isolate each request reaches', async () => {
    host.env = { LIVE_ROOM: fakeRooms().binding };
    const answers = [];
    for (let ask = 0; ask < 121; ask += 1) {
      _clearRateLimits();
      answers.push(await walkChannels(null));
    }

    expect(answers.at(-2)).toMatchObject({ ok: true });
    expect(answers.at(-1)).toEqual(fail('eng.err.tooMany'));
  });

  it('refuse what is not a video from a file', async () => {
    expect(await startFromArchive('install-1', { from: 'sample' }, CHOICES, false)).toEqual(fail('err.invalid'));
  });
});

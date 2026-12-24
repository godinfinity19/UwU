import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The workspace's sample, read for its page: any member of the organisation reads it, a member of another reads none,
 * and what the page shows of it is what the workspace already keeps. Nothing is written and no one is asked.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const FOREIGN_INSTALL = '66666666-6666-4666-8666-000000000001';
const VIDEO_ROW = 'c0000000-0000-4000-8000-000000000001';
const VIDEO = 'sampleVid01';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'viewer' }));

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));

const { readSample } = await import('./sample-actions');

const sample = { videoId: VIDEO, accountId: 'a0000000-0000-4000-8000-000000000003', fileName: 'sample.mp4', fileSizeBytes: 734_003_200, durationMs: 1_812_345 };
const install = (over: Row = {}): Row => ({ id: INSTALL, org_id: ORG, template_id: 'content-repost', status: 'active', config: { sample }, ...over });
const video = (over: Row = {}): Row => ({ id: VIDEO_ROW, org_id: ORG, video_id: VIDEO, title: 'The sample talk', list_key: `2026-12-01T10:00:00.000Z|${VIDEO}`, ...over });

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.workflow_installs = [install(), install({ id: FOREIGN_INSTALL, org_id: OTHER_ORG })];
  state.db.tables.channel_videos = [video()];
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Every query filters on the caller's organisation, and none writes. */
function expectReadsOfOneOrganisation(): void {
  expect(state.db.queries.length).toBeGreaterThan(0);
  for (const query of state.db.queries) {
    expect(query.op, query.table).toBe('select');
    expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG]);
  }
}

describe('readSample', () => {
  it('lets any member read the sample: its title and picture from the channel’s list, its file from the install', async () => {
    expect(await readSample(INSTALL)).toEqual({
      ok: true,
      value: { title: 'The sample talk', picture: `/api/channel-videos/${VIDEO_ROW}/picture`, fileName: 'sample.mp4', sizeBytes: 734_003_200 },
    });
    expectReadsOfOneOrganisation();
  });

  it('names it by its file, with no picture, when this organisation’s lists do not hold its video', async () => {
    const byItsFile = { ok: true, value: { title: 'sample.mp4', picture: null, fileName: 'sample.mp4', sizeBytes: 734_003_200 } };
    for (const videos of [[], [video({ org_id: OTHER_ORG })], [video({ video_id: 'otherVideo1' })]]) {
      state.db.tables.channel_videos = videos;
      expect(await readSample(INSTALL)).toEqual(byItsFile);
    }
    expectReadsOfOneOrganisation();
  });

  it('names it by its file when its video is kept with no title, and still shows the picture', async () => {
    state.db.tables.channel_videos = [video({ title: '' })];
    expect(await readSample(INSTALL)).toMatchObject({ ok: true, value: { title: 'sample.mp4', picture: `/api/channel-videos/${VIDEO_ROW}/picture` } });
  });

  it('still shows the sample when the lists cannot be read, and says so in the log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures.channel_videos = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await readSample(INSTALL)).toMatchObject({ ok: true, value: { title: 'sample.mp4', picture: null } });
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('reads no sample for a member of another organisation, and looks no video up for them', async () => {
    expect(await readSample(FOREIGN_INSTALL)).toEqual({ ok: true, value: null });
    expect(state.db.queries.map((q) => q.table)).toEqual(['workflow_installs']);
    expectReadsOfOneOrganisation();
  });

  it('reads none from an install that keeps none, that a start would refuse, or that is not an install', async () => {
    const installs = [
      install({ config: {} }),
      install({ config: { sample: { ...sample, videoId: 'short' } } }),
      install({ status: 'removed' }),
      install({ template_id: 'lead-capture' }),
    ];
    for (const kept of installs) {
      state.db.tables.workflow_installs = [kept];
      expect(await readSample(INSTALL), JSON.stringify(kept)).toEqual({ ok: true, value: null });
    }
    expect(await readSample('not-an-install')).toEqual({ ok: true, value: null });
    expect(await readSample(undefined as never)).toEqual({ ok: true, value: null });
  });

  it('says so when the install cannot be read, and when nobody is signed in', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures.workflow_installs = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await readSample(INSTALL)).toEqual({ ok: false, key: 'err.unexpected' });

    state.db.queries.length = 0;
    state.db.user = null;
    expect(await readSample(INSTALL)).toEqual({ ok: false, key: 'err.signIn' });
    expect(state.db.queries).toHaveLength(0);
  });
});

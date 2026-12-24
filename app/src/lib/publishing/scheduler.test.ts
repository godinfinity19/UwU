import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';
import { leasesTaken, runOnOurServer } from '@/test/start-journal';

/**
 * The scheduler at its boundary (ADR-117): an in-memory Supabase records every query, and the engine's doors and
 * Meta's calls are stubbed (`lib/meta/*.test.ts` tests those against a fake Meta). No person is present: each
 * promise here is one the minute keeps on its own. What platforms hold is moved in every organisation and written
 * within its own; a Reel Meta holds for a time still to come is not asked about; the due Reels are named oldest
 * first; the minute stops asking when its time is spent; a due Reel is sent once, never early, with what was chosen
 * read again; and nothing is sent for a Reel whose choices or run can no longer be read.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const RUN = '77777777-7777-4777-8777-777777777777';
const PAGE = 'a0000000-0000-4000-8000-000000000001';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';
const OTHER_PAGE = 'a0000000-0000-4000-8000-000000000003';

/** Test values kept in constants whose names say what they stand for (ISSUES ME-118). */
const APP_KEY = 'app-key-for-tests';
const PAGE_ACCESS = 'page-access';
const THEIR_ACCESS = 'their-access';
const SEALED_PAGE = `sealed(${PAGE_ACCESS})`;
const SEALED_THEIRS = `sealed(${THEIR_ACCESS})`;
const SEALED_WEBHOOK = 'sealed(webhook words)';

/** The minute these tests run at, and the moments around it. */
const NOW = Date.parse('2026-11-20T18:30:00.000Z');
const minutesFromNow = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  seal: (plain: string): string => `sealed(${plain})`,
  unseal: (sealed: string): string => sealed.replace(/^sealed\((.*)\)$/, '$1'),
  engine: { askAboutRun: vi.fn(), askForClip: vi.fn() },
  /** what an organisation's open pages were told (`publishLive`) */
  live: vi.fn(),
  meta: {
    publishPageReel: vi.fn(),
    startInstagramReel: vi.fn(),
    pageReelProgress: vi.fn(),
    instagramContainerStatus: vi.fn(),
    publishInstagramContainer: vi.fn(),
    instagramPermalink: vi.fn(),
    deleteReel: vi.fn(),
    reelPermalink: vi.fn(),
  },
  tests: { createAbTest: vi.fn(), readAbTest: vi.fn() },
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
}));

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));

vi.mock('@/lib/live/publish', () => ({ publishLive: async (...told: unknown[]) => state.live(...told) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: state.seal,
  decryptSecret: state.unseal,
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: state.engine.askAboutRun,
  askForClip: state.engine.askForClip,
}));
vi.mock('@/lib/meta/reels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/reels')>()),
  ...state.meta,
}));
vi.mock('@/lib/meta/ab-tests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/ab-tests')>()),
  ...state.tests,
}));

const { HELD_PER_MINUTE, HELD_READ_PER_MINUTE, planPublishing } = await import('./scheduler');
const { startScheduled } = await import('./publisher');

const account = (overrides: Row = {}): Row => ({
  id: PAGE,
  org_id: ORG,
  platform: 'facebook',
  external_id: '1234',
  name: 'Corner Shop',
  handle: null,
  parent_id: null,
  token_ciphertext: SEALED_PAGE,
  token_expires_at: null,
  status: 'connected',
  last_error: null,
  connected_by: 'u-1',
  connected_at: '2026-11-13T09:00:00.000Z',
  updated_at: '2026-11-13T09:00:00.000Z',
  ...overrides,
});

/** What a person chose for an Instagram Reel, kept on its row the way the publish window's schema reads it. */
const instagramChoices = (overrides: Row = {}): Row => ({
  caption: 'New in the shop',
  hashtags: ['sale'],
  shareToFeed: false,
  collaborators: ['partner.shop'],
  peopleTags: [],
  coverAtMs: 2500,
  audioName: 'Shop sounds',
  trial: 'off',
  aiLabel: true,
  ...overrides,
});

const publication = (overrides: Row = {}): Row => ({
  id: 'b0000000-0000-4000-8000-000000000001',
  org_id: ORG,
  account_id: PAGE,
  run_id: RUN,
  clip_number: 1,
  status: 'processing',
  external_id: '555',
  container_id: null,
  ab_test_id: null,
  permalink: null,
  caption: 'New in the shop\n\n#sale',
  options: {},
  scheduled_for: null,
  error: null,
  published_by: 'u-1',
  created_at: '2026-11-13T10:00:00.000Z',
  updated_at: minutesFromNow(-5),
  published_at: null,
  ...overrides,
});

/** A scheduled Instagram Reel the control plane holds, as the publish window left it. */
const heldReel = (overrides: Row = {}): Row =>
  publication({
    account_id: INSTAGRAM,
    status: 'scheduled',
    external_id: null,
    scheduled_for: minutesFromNow(-1),
    options: { instagram: instagramChoices() },
    ...overrides,
  });

const connection = (overrides: Row = {}): Row => ({
  id: CONN,
  org_id: ORG,
  engine: 'n8n',
  base_url: 'https://n8n.shop.example.com',
  webhook_secret_ciphertext: SEALED_WEBHOOK,
  status: 'connected',
  ...overrides,
});

const rowsOf = (table: string): Row[] => state.db.tables[table] ?? [];
const rowById = (id: string): Row | undefined => rowsOf('publications').find((row) => row.id === id);

beforeEach(() => {
  // the Meta app as the Worker's secrets set it: Facebook's and Instagram's channels read it for every call
  vi.stubEnv('META_APP_ID', '123456789');
  vi.stubEnv('META_APP_SECRET', APP_KEY);
  state.db = fakeDatabase();
  state.db.user = null;
  state.db.tables.engine_connections = [connection()];
  state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '16', status: 'succeeded' }];
  state.db.tables.publishing_accounts = [
    account(),
    account({ id: INSTAGRAM, platform: 'instagram', external_id: '17841', name: 'cornershop', handle: 'cornershop', parent_id: PAGE }),
    account({
      id: OTHER_PAGE,
      org_id: OTHER_ORG,
      external_id: '5678',
      name: 'Someone else',
      token_ciphertext: SEALED_THEIRS,
    }),
  ];
  state.db.tables.publications = [];
  for (const fn of [...Object.values(state.engine), ...Object.values(state.meta), ...Object.values(state.tests)]) fn.mockReset();
  state.live.mockReset();
  state.engine.askAboutRun.mockResolvedValue({
    ok: true,
    value: { status: 'succeeded', finishedAt: '2026-11-13T10:15:00.000Z', error: null, progress: null, clips: [{ n: 1, seconds: 61.5, bytes: 5, checks: [] }], dropped: [] },
  });
  state.engine.askForClip.mockImplementation(async () => ({
    ok: true,
    value: {
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4, 5]));
          controller.close();
        },
      }),
      length: 5,
    },
  }));
  state.meta.startInstagramReel.mockResolvedValue({ ok: true, value: { containerId: '9001', refused: [], delivered: true } });
  state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'published', permalink: 'https://www.facebook.com/reel/555/', reason: null } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('planPublishing', () => {
  it('moves what platforms hold in every organisation, and writes each within its own', async () => {
    const mine = publication();
    const theirs = publication({ id: 'b0000000-0000-4000-8000-000000000002', org_id: OTHER_ORG, account_id: OTHER_PAGE, external_id: '556' });
    state.db.tables.publications = [mine, theirs];

    const plan = await planPublishing({ now: NOW });

    expect(plan).toEqual({ asked: 2, due: [] });
    expect(rowById(String(mine.id))).toMatchObject({ status: 'published', permalink: 'https://www.facebook.com/reel/555/' });
    expect(rowById(String(theirs.id))).toMatchObject({ status: 'published' });
    const theirAuth = { token: THEIR_ACCESS, appSecret: APP_KEY };
    expect(state.meta.pageReelProgress).toHaveBeenCalledWith('556', theirAuth);
    const writes = state.db.queries.filter((query) => query.op === 'update');
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) {
      const id = write.filters.find(([column]) => column === 'id')?.[2];
      expect(write.filters, `update of ${String(id)}`).toContainEqual(['org_id', 'eq', rowById(String(id))?.org_id]);
    }
    expect(queriesBy(state.db, 'user')).toEqual([]);
  });

  it('asks nothing about a Page Reel Meta holds for a time still to come, and asks once its time has come', async () => {
    state.db.tables.publications = [
      publication({ id: 'b0000000-0000-4000-8000-000000000003', status: 'scheduled', external_id: '557', scheduled_for: minutesFromNow(60 * 24 * 20) }),
      publication({ id: 'b0000000-0000-4000-8000-000000000004', status: 'scheduled', external_id: '558', scheduled_for: minutesFromNow(-2) }),
    ];

    await planPublishing({ now: NOW });

    expect(state.meta.pageReelProgress).toHaveBeenCalledTimes(1);
    expect(state.meta.pageReelProgress).toHaveBeenCalledWith('558', expect.anything());
  });

  it('asks nothing about an A/B test that starts later, and asks about one started at once or whose time has come', async () => {
    state.tests.readAbTest.mockResolvedValue({ ok: true, value: { winner: null } });
    state.db.tables.publications = [
      publication({ id: 'b0000000-0000-4000-8000-000000000011', status: 'testing', external_id: '561', ab_test_id: '7001', scheduled_for: minutesFromNow(60 * 24 * 20) }),
      publication({ id: 'b0000000-0000-4000-8000-000000000012', status: 'testing', external_id: '562', ab_test_id: '7002', scheduled_for: minutesFromNow(-2) }),
      publication({ id: 'b0000000-0000-4000-8000-000000000013', status: 'testing', external_id: '563', ab_test_id: '7003', scheduled_for: null }),
    ];

    const plan = await planPublishing({ now: NOW });

    expect(plan).toEqual({ asked: 2, due: [] });
    expect(state.tests.readAbTest.mock.calls.map(([testId]) => testId).sort()).toEqual(['7002', '7003']);
  });

  it('names the Instagram Reels whose time has come, the oldest first, and none still to come or held by Meta', async () => {
    state.db.tables.publications = [
      heldReel({ id: 'b0000000-0000-4000-8000-000000000005', scheduled_for: minutesFromNow(-2) }),
      heldReel({ id: 'b0000000-0000-4000-8000-000000000006', scheduled_for: minutesFromNow(-10) }),
      heldReel({ id: 'b0000000-0000-4000-8000-000000000007', scheduled_for: minutesFromNow(10) }),
      publication({ id: 'b0000000-0000-4000-8000-000000000008', status: 'scheduled', external_id: '559', scheduled_for: minutesFromNow(-5) }),
    ];

    const plan = await planPublishing({ now: NOW });

    expect(plan).toMatchObject({ due: ['b0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005'] });
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('stops asking once the minute’s time is spent, the least recently asked first, and still names what is due', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.tables.publications = [
      publication({ id: 'b0000000-0000-4000-8000-000000000009', external_id: '601', updated_at: minutesFromNow(-3) }),
      publication({ id: 'b0000000-0000-4000-8000-000000000010', external_id: '602', updated_at: minutesFromNow(-9) }),
      heldReel({ id: 'b0000000-0000-4000-8000-000000000011' }),
    ];
    let elapsed = 0;
    state.meta.pageReelProgress.mockImplementation(async () => {
      elapsed += 40_000;
      return { ok: true, value: { state: 'processing', permalink: null, reason: null } };
    });

    const plan = await planPublishing({ now: NOW, budgetMs: 25_000, clock: () => NOW + elapsed });

    expect(state.meta.pageReelProgress).toHaveBeenCalledTimes(1);
    expect(state.meta.pageReelProgress).toHaveBeenCalledWith('602', expect.anything());
    expect(plan).toEqual({ asked: 1, due: ['b0000000-0000-4000-8000-000000000011'] });
    expect(warned.mock.calls.flat().join(' ')).toMatch(/1 of 2/);
  });

  describe('publications that cannot be asked about', () => {
    /** So many ids of their own, the same length and in order. */
    const ids = (count: number): string[] => Array.from({ length: count }, (_, i) => `c0000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const theirReel = (overrides: Row = {}): Row => publication({ org_id: OTHER_ORG, account_id: OTHER_PAGE, external_id: '900', updated_at: minutesFromNow(-3), ...overrides });

    it('never hold up another organisation: a month of Reels Meta held for a Page whose sign-in has ended', async () => {
      state.db.tables.publishing_accounts = rowsOf('publishing_accounts').map((row) => (row.id === PAGE ? { ...row, status: 'error' } : row));
      const stuck = ids(30).map((id, day) => publication({ id, status: 'scheduled', external_id: `8${day}`, scheduled_for: minutesFromNow(-1440 * (30 - day)), updated_at: minutesFromNow(-1440 * 40) }));
      state.db.tables.publications = [...stuck, theirReel()];

      const plan = await planPublishing({ now: NOW });

      expect(state.meta.pageReelProgress.mock.calls.map(([videoId]) => videoId)).toEqual(['900']);
      expect(rowById(String(theirReel().id))).toMatchObject({ status: 'published' });
      expect(plan).toEqual({ asked: 1, due: [] });
    });

    it('go to the back of the line, as they stand, so more of them than one minute reads still let the rest through', async () => {
      state.db.tables.publishing_accounts = rowsOf('publishing_accounts').map((row) => (row.id === PAGE ? { ...row, status: 'error' } : row));
      const stuck = ids(HELD_READ_PER_MINUTE + 1).map((id) => publication({ id, updated_at: minutesFromNow(-60) }));
      state.db.tables.publications = [...stuck, theirReel()];

      await planPublishing({ now: NOW });
      expect(state.meta.pageReelProgress).not.toHaveBeenCalled();
      await planPublishing({ now: NOW + 60_000 });

      expect(rowById(String(theirReel().id))).toMatchObject({ status: 'published' });
      expect(rowById(String(stuck[0]?.id))).toMatchObject({ status: 'processing', external_id: '555', error: null });
      // nothing about them changed, so no page is told
      expect(state.live.mock.calls).toEqual([[OTHER_ORG, 'runs']]);
    });

    it('go to the back of the line when they break on the way, and the ones behind them are asked the next minute', async () => {
      state.db.tables.publishing_accounts = rowsOf('publishing_accounts').map((row) => (row.id === PAGE ? { ...row, token_ciphertext: null } : row));
      state.db.tables.publications = [...ids(HELD_PER_MINUTE).map((id) => publication({ id, updated_at: minutesFromNow(-60) })), theirReel()];
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      await planPublishing({ now: NOW });
      expect(state.meta.pageReelProgress).not.toHaveBeenCalled();
      await planPublishing({ now: NOW + 60_000 });

      expect(rowById(String(theirReel().id))).toMatchObject({ status: 'published' });
    });

    it('take no place of one that can be: a review Snap was asked about two minutes ago is not asked about yet', async () => {
      const snap = 'a0000000-0000-4000-8000-000000000009';
      state.db.tables.publishing_accounts = [...rowsOf('publishing_accounts'), account({ id: snap, platform: 'snapchat', external_id: 'profile-1', token_expires_at: minutesFromNow(600) })];
      const inReview = ids(HELD_PER_MINUTE).map((id) => publication({ id, account_id: snap, updated_at: minutesFromNow(-4) }));
      state.db.tables.publications = [...inReview, theirReel()];

      const plan = await planPublishing({ now: NOW });

      expect(plan).toEqual({ asked: 1, due: [] });
      expect(rowById(String(theirReel().id))).toMatchObject({ status: 'published' });
      // left where it stands in the line: its own rest is counted from the last time Snap was asked
      expect(rowById(String(inReview[0]?.id))).toMatchObject({ updated_at: minutesFromNow(-4) });
    });
  });

  it('asks platforms about so many a minute and no more, and about the rest first the next minute', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'processing', permalink: null, reason: null } });
    state.db.tables.publications = Array.from({ length: HELD_PER_MINUTE + 2 }, (_, i) =>
      publication({ id: `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`, external_id: String(1000 + i), updated_at: minutesFromNow(-90 + i) }),
    );

    expect(await planPublishing({ now: NOW })).toMatchObject({ asked: HELD_PER_MINUTE });
    expect(state.meta.pageReelProgress).toHaveBeenCalledTimes(HELD_PER_MINUTE);
    await planPublishing({ now: NOW + 60_000 });

    const secondMinute = state.meta.pageReelProgress.mock.calls.slice(HELD_PER_MINUTE).map(([videoId]) => videoId);
    expect(secondMinute.slice(0, 2)).toEqual([String(1000 + HELD_PER_MINUTE), String(1000 + HELD_PER_MINUTE + 1)]);
  });

  it('keeps moving the others when one cannot be moved, and tells which', async () => {
    state.told = [];
    const broke = new Error('socket closed');
    state.db.tables.publications = [
      publication({ id: 'b0000000-0000-4000-8000-000000000012', external_id: '701', updated_at: minutesFromNow(-9) }),
      publication({ id: 'b0000000-0000-4000-8000-000000000013', external_id: '702', updated_at: minutesFromNow(-3) }),
    ];
    state.meta.pageReelProgress.mockRejectedValueOnce(broke);

    const plan = await planPublishing({ now: NOW });

    expect(plan).toEqual({ asked: 2, due: [] });
    expect(rowById('b0000000-0000-4000-8000-000000000013')).toMatchObject({ status: 'published' });
    expect(state.told).toEqual([
      ['minute.failed', expect.stringContaining('b0000000-0000-4000-8000-000000000012'), 'error', { lane: 'publishing', op: 'one' }, { cause: broke }],
    ]);
  });

  it('answers the database’s failure, so the minute is logged and the next one tries again', async () => {
    state.db.failures.publications = { code: '08006', message: 'connection failure' };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const plan = await planPublishing({ now: NOW });

    expect(plan).toMatchObject({ ok: false });
    expect(state.meta.pageReelProgress).not.toHaveBeenCalled();
  });
});

describe('startScheduled', () => {
  it('sends a due Instagram Reel once, with what was chosen: a second delivery finds it taken', async () => {
    const reel = heldReel();
    state.db.tables.publications = [reel];

    const first = await startScheduled(String(reel.id), NOW);
    const second = await startScheduled(String(reel.id), NOW);

    expect(first).toEqual({ accountId: INSTAGRAM, status: 'processing', key: null });
    expect(second).toBeNull();
    expect(state.meta.startInstagramReel).toHaveBeenCalledTimes(1);
    const pageAuth = { token: PAGE_ACCESS, appSecret: APP_KEY };
    expect(state.meta.startInstagramReel).toHaveBeenCalledWith(
      expect.objectContaining({
        instagramId: '17841',
        auth: pageAuth,
        caption: 'New in the shop\n\n#sale',
        shareToFeed: false,
        collaborators: ['partner.shop'],
        coverAtMs: 2500,
        audioName: 'Shop sounds',
        aiLabel: true,
      }),
    );
    expect(rowById(String(reel.id))).toMatchObject({ status: 'processing', container_id: '9001' });
    expect(queriesBy(state.db, 'user')).toEqual([]);
  });

  it('never starts a Reel before its time, and reads nothing from its engine', async () => {
    const reel = heldReel({ scheduled_for: minutesFromNow(3) });
    state.db.tables.publications = [reel];

    expect(await startScheduled(String(reel.id), NOW)).toBeNull();

    expect(rowById(String(reel.id))).toMatchObject({ status: 'scheduled' });
    expect(state.engine.askAboutRun).not.toHaveBeenCalled();
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('sends nothing for a Reel whose kept choices no longer read, and marks it failed', async () => {
    const reel = heldReel({ options: { instagram: instagramChoices({ caption: 42 }) } });
    state.db.tables.publications = [reel];

    const outcome = await startScheduled(String(reel.id), NOW);

    expect(outcome).toMatchObject({ status: 'failed', key: 'pub.err.noOptions' });
    expect(rowById(String(reel.id))).toMatchObject({ status: 'failed', error: 'pub.err.noOptions' });
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('marks a Reel whose run can no longer be opened failed, with the reason in the server’s log only', async () => {
    const logged = serverLog();
    state.db.tables.engine_connections = [connection({ engine: 'make' })];
    const reel = heldReel();
    state.db.tables.publications = [reel];

    const outcome = await startScheduled(String(reel.id), NOW);

    expect(outcome).toMatchObject({ status: 'failed', key: 'pub.err.clip' });
    expect(logged()).toContain('clips.err.notN8n');
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  describe('a Reel’s kept cover (ADR-151), when its send ends before Meta has the clip', () => {
    const keptFor = (reel: Row): void => {
      state.db.objects[`covers/${ORG}/${String(reel.id)}.jpg`] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
    };

    it('is let go when Meta refuses the Reel’s container', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const reel = heldReel();
      state.db.tables.publications = [reel];
      keptFor(reel);
      state.meta.startInstagramReel.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 36003, detail: 'aspect ratio' } });

      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'failed' });
      expect(state.db.objects).toEqual({});
    });

    it('is let go when the Reel’s clip cannot be opened', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const reel = heldReel();
      state.db.tables.publications = [reel];
      keptFor(reel);
      state.engine.askForClip.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } });

      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.clip' });
      expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
      expect(state.db.objects).toEqual({});
    });

    it('is let go when the Meta app is not set up on the Worker, which is told', async () => {
      state.told = [];
      vi.stubEnv('META_APP_SECRET', '');
      const reel = heldReel();
      state.db.tables.publications = [reel];
      keptFor(reel);

      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.notSetUp' });
      expect(state.told).toEqual([['publishing.setup', expect.stringContaining('META_APP_SECRET'), 'error', { platform: 'meta' }]]);
      expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
      expect(state.db.objects).toEqual({});
    });
  });

  describe('a Reel Meta refuses for a limit (ADR-158)', () => {
    const keptFor = (reel: Row): void => {
      state.db.objects[`covers/${ORG}/${String(reel.id)}.jpg`] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
    };
    const limitUntil = (retryAt?: number) => ({ ok: false, error: { kind: 'limit', detail: 'Application request limit reached', ...(retryAt === undefined ? {} : { retryAt }) } });
    const waitedUntil = (row: Row | undefined): number => Date.parse(String(row?.scheduled_for));

    it('waits for the time Meta named, once, keeping its cover, and says why its time moved', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const reel = heldReel();
      state.db.tables.publications = [reel];
      keptFor(reel);
      state.meta.startInstagramReel.mockResolvedValue(limitUntil(NOW + 19 * 60_000));

      expect(await startScheduled(String(reel.id), NOW)).toEqual({ accountId: INSTAGRAM, status: 'scheduled', key: 'pub.wait.limit' });

      const waiting = rowById(String(reel.id));
      expect(waiting).toMatchObject({ status: 'scheduled', error: 'pub.err.limit', external_id: null });
      expect(waitedUntil(waiting)).toBeGreaterThanOrEqual(NOW + 19 * 60_000);
      expect(waitedUntil(waiting)).toBeLessThan(NOW + 24 * 60_000);
      expect(Object.keys(state.db.objects)).toEqual([`covers/${ORG}/${String(reel.id)}.jpg`]);
      // every step after the claim, the one that sends it back to wait included, stays within its organisation
      for (const query of state.db.queries.slice(1)) expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
      // and it moves the row back only while this send's claim still holds it: a row something else moved on stays as it is
      const sentBack = state.db.queries.find((query) => query.op === 'update' && (query.values as Record<string, unknown> | undefined)?.error === 'pub.err.limit');
      expect(sentBack?.filters).toContainEqual(['status', 'eq', 'uploading']);
      // nothing more before its new time
      expect(await startScheduled(String(reel.id), NOW + 60_000)).toBeNull();
    });

    it('goes out at the new time, and the limit no longer stands on its row', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const reel = heldReel();
      state.db.tables.publications = [reel];
      state.meta.startInstagramReel.mockResolvedValueOnce(limitUntil(NOW + 19 * 60_000));
      await startScheduled(String(reel.id), NOW);

      expect(await startScheduled(String(reel.id), NOW + 25 * 60_000)).toEqual({ accountId: INSTAGRAM, status: 'processing', key: null });
      expect(rowById(String(reel.id))).toMatchObject({ status: 'processing', container_id: '9001', error: null });
      expect(state.meta.startInstagramReel).toHaveBeenCalledTimes(2);
    });

    it('waits ten minutes when Meta named no time', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const reel = heldReel();
      state.db.tables.publications = [reel];
      state.meta.startInstagramReel.mockResolvedValue(limitUntil());

      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'scheduled' });
      const until = waitedUntil(rowById(String(reel.id)));
      expect(until).toBeGreaterThanOrEqual(NOW + 10 * 60_000);
      expect(until).toBeLessThan(NOW + 15 * 60_000);
    });

    it('is told on its second refusal, and its cover let go', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const reel = heldReel({ error: 'pub.err.limit' });
      state.db.tables.publications = [reel];
      keptFor(reel);
      state.meta.startInstagramReel.mockResolvedValue(limitUntil(NOW + 19 * 60_000));

      expect(await startScheduled(String(reel.id), NOW)).toEqual({ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.limit' });
      expect(rowById(String(reel.id))).toMatchObject({ status: 'failed', error: 'pub.err.limit' });
      expect(state.db.objects).toEqual({});
    });

    it('is told at once when the time Meta named is more than a day away', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const reel = heldReel();
      state.db.tables.publications = [reel];
      state.meta.startInstagramReel.mockResolvedValue(limitUntil(NOW + 30 * 60 * 60_000));

      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.limit' });
    });
  });

  describe('a Reel whose clip is on a server the company runs (ADR-199)', () => {
    const cover = (reel: Row): string => `covers/${ORG}/${String(reel.id)}.jpg`;
    const dueOnOurServer = (verdict: 'open' | 'held', overrides: Row = {}): Row => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      runOnOurServer(state.db, ORG, CONN, verdict);
      const reel = heldReel(overrides);
      state.db.tables.publications = [reel];
      state.db.objects[cover(reel)] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
      return reel;
    };
    const waitOf = (row: Row | undefined, from: number): number => Date.parse(String(row?.scheduled_for)) - from;
    const HOUR = 60 * 60_000;

    it('goes out under one lease of the server, settled once Meta answered', async () => {
      const reel = dueOnOurServer('open');
      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'processing' });
      expect(leasesTaken(state.db)).toEqual([{ kind: 'publication', outcome: 'settled' }]);
    });

    it('leaves the lease unknown when Meta never answered', async () => {
      const reel = dueOnOurServer('open');
      state.meta.startInstagramReel.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'socket hang up' } });
      expect(await startScheduled(String(reel.id), NOW)).toMatchObject({ status: 'failed' });
      expect(leasesTaken(state.db)).toEqual([{ kind: 'publication', outcome: 'unknown' }]);
    });

    it('waits an hour while the server is being handed over, its cover kept and nothing opened off the server', async () => {
      const reel = dueOnOurServer('held');

      expect(await startScheduled(String(reel.id), NOW)).toEqual({ accountId: INSTAGRAM, status: 'scheduled', key: 'err.handover' });

      const waiting = rowById(String(reel.id));
      expect(waiting).toMatchObject({ status: 'scheduled', error: 'err.handover' });
      expect(waitOf(waiting, NOW)).toBeGreaterThanOrEqual(HOUR);
      expect(waitOf(waiting, NOW)).toBeLessThan(HOUR + 5 * 60_000);
      expect(Object.keys(state.db.objects)).toEqual([cover(reel)]);
      expect(state.engine.askForClip).not.toHaveBeenCalled();
      expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
    });

    it('waits hour after hour for as long as the handover lasts, and goes out once it is called off', async () => {
      const reel = dueOnOurServer('held');
      for (const hours of [0, 2, 4]) {
        const now = NOW + hours * HOUR;
        expect(await startScheduled(String(reel.id), now), `after ${hours} hours`).toMatchObject({ status: 'scheduled', key: 'err.handover' });
        expect(waitOf(rowById(String(reel.id)), now)).toBeGreaterThanOrEqual(HOUR);
      }

      state.db.functions.ops_start_open = () => ({ data: 'open', error: null });
      expect(await startScheduled(String(reel.id), NOW + 6 * HOUR)).toMatchObject({ status: 'processing' });
      expect(rowById(String(reel.id))).toMatchObject({ status: 'processing', error: null });
    });

    it('waits ten minutes when the journal cannot say whether it may go, and fails when it still cannot', async () => {
      const reel = dueOnOurServer('open');
      state.db.functions.ops_start_open = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });

      expect(await startScheduled(String(reel.id), NOW)).toEqual({ accountId: INSTAGRAM, status: 'scheduled', key: 'err.unexpected' });
      const waited = waitOf(rowById(String(reel.id)), NOW);
      expect(waited).toBeGreaterThanOrEqual(10 * 60_000);
      expect(waited).toBeLessThan(15 * 60_000);

      expect(await startScheduled(String(reel.id), NOW + 20 * 60_000)).toMatchObject({ status: 'failed', key: 'err.unexpected' });
      expect(rowById(String(reel.id))).toMatchObject({ status: 'failed', error: 'err.unexpected' });
      expect(state.db.objects).toEqual({});
      expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
    });
  });

  it('reaches the account and the run only within the publication’s own organisation', async () => {
    const reel = heldReel();
    state.db.tables.publications = [reel];

    await startScheduled(String(reel.id), NOW);

    const [claim, ...after] = state.db.queries;
    expect(claim).toMatchObject({ table: 'publications', op: 'update' });
    expect(after.length).toBeGreaterThan(0);
    for (const query of after) expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
  });
});

describe('what an organisation’s open pages are told by the minute (ADR-122)', () => {
  // no person pressed anything: a page that is open still hears that a clip moved on, and reads it again
  it('tells each organisation whose publications were asked about, once', async () => {
    state.db.tables.publications = [
      publication(),
      publication({ id: 'b0000000-0000-4000-8000-000000000003', external_id: '557' }),
      publication({ id: 'b0000000-0000-4000-8000-000000000002', org_id: OTHER_ORG, account_id: OTHER_PAGE, external_id: '556' }),
    ];

    await planPublishing({ now: NOW });

    expect(state.live.mock.calls.map(([org, topic]) => `${String(org)} ${String(topic)}`).sort()).toEqual([`${ORG} runs`, `${OTHER_ORG} runs`]);
  });

  it('tells nobody in a minute that had nothing to ask about', async () => {
    await planPublishing({ now: NOW });
    expect(state.live).not.toHaveBeenCalled();
  });

  it('tells the organisation of a Reel the minute started', async () => {
    const reel = heldReel();
    state.db.tables.publications = [reel];
    await startScheduled(String(reel.id), NOW);
    expect(state.live).toHaveBeenCalledWith(ORG, 'runs');
  });

  it('tells nobody of a Reel another delivery had taken', async () => {
    const reel = heldReel();
    state.db.tables.publications = [reel];
    await startScheduled(String(reel.id), NOW);
    state.live.mockReset();
    await startScheduled(String(reel.id), NOW);
    expect(state.live).not.toHaveBeenCalled();
  });
});

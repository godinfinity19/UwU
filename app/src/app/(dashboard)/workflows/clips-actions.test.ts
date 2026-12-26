import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { MESSAGES } from '@/lib/messages';
import type { MemberRole } from '@/lib/org/types';
import type { ProgressReport } from '@/lib/progress/model';
import { isolate } from '@/lib/text';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';
import { leasesTaken, runOnOurServer } from '@/test/start-journal';

/**
 * The clips actions at their boundary: an in-memory Supabase plays the database and records every query with
 * its filters, and the template's engine calls are stubbed (`engine.test.ts` tests them against a fake engine).
 * Each assertion is a promise the actions make: the role is checked before anything happens, a key is derived
 * and never stored, the engine is sent a video's id, every query is scoped to the
 * caller's organization, and a run that ended is never taken back to running.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const MAKE_CONN = '33333333-3333-4333-8333-333333333333';
const BARE_CONN = '44444444-4444-4444-8444-444444444444';
// A message key, named here: written after `key:` with its digit, gitleaks' generic-api-key rule reads it as a secret.
const NOT_N8N = 'clips.err.notN8n';
const FOREIGN_CONN = '55555555-5555-4555-8555-555555555555';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const OTHER_INSTALL = '66666666-6666-4666-8666-000000000001';
const RUN = '77777777-7777-4777-8777-777777777777';
const OTHER_RUN = '77777777-7777-4777-8777-000000000001';
const STORED_HOST = 'https://n8n.shop.example.com';
const API_KEY = 'the-shop-key'; // made up: the secret gate reads a longer, random-looking value as a real key
const WEBHOOK_SECRET = 'the shop webhook secret';
/** The run key, computed apart from the code under test. */
const RUN_KEY = createHmac('sha256', WEBHOOK_SECRET).update('uwu content-repost run key v1').digest('hex');
const VIDEO = 'dQw4w9WgXcQ';
const ANOTHER_VIDEO = 'aBcDeFgHiJk';
const LINK = `https://www.youtube.com/watch?v=${VIDEO}`;

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  published: [] as Array<{ orgId: string; topic: string }>,
  told: vi.fn(),
  revalidated: [] as string[],
  engine: { hasRunWorkflow: vi.fn(), setRunKey: vi.fn(), askToStart: vi.fn(), askAboutRun: vi.fn() },
  /** the pass a run hears its file with (`engine-model/pass.ts`): the dashboard has an address, unless a test says it has none */
  hearing: vi.fn(),
  /** whether the editor's seat has a writer (`editor/router.ts`) */
  ready: false,
  /** one video as its owner's sign-in reads it (`youtube/owned-video.ts`, ADR-173) */
  ownedVideo: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path);
  },
}));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: state.told }));
vi.mock('@/lib/live/publish', () => ({
  publishLive: async (orgId: string, topic: string) => {
    state.published.push({ orgId, topic });
  },
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  hasRunWorkflow: state.engine.hasRunWorkflow,
  setRunKey: state.engine.setRunKey,
  askToStart: state.engine.askToStart,
  askAboutRun: state.engine.askAboutRun,
}));

vi.mock('@/lib/engine-model/pass', () => ({ hearingHandoff: state.hearing }));
vi.mock('@/lib/editor/router', () => ({ editorReady: () => state.ready }));
vi.mock('@/lib/youtube/owned-video', () => ({ readOwnedVideo: state.ownedVideo }));
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }));

const { checkClipsReady, setUpClips, startFromVideo } = await import('./clips-actions');
const { readClips } = await import('./clips-read-actions');

const connection = (overrides: Row = {}): Row => ({
  id: CONN,
  org_id: ORG,
  engine: 'n8n',
  base_url: STORED_HOST,
  api_key_ciphertext: `sealed(${API_KEY})`,
  webhook_secret_ciphertext: `sealed(${WEBHOOK_SECRET})`,
  status: 'connected',
  ...overrides,
});

const install = (overrides: Row = {}): Row => ({
  id: INSTALL,
  org_id: ORG,
  connection_id: CONN,
  template_id: 'content-repost',
  template_version: 1,
  engine_workflow_id: 'uwuContentRepost',
  status: 'active',
  last_error: null,
  installed_at: '2026-11-13T09:00:00.000Z',
  ...overrides,
});

const run = (overrides: Row = {}): Row => ({
  id: RUN,
  org_id: ORG,
  connection_id: CONN,
  install_id: INSTALL,
  engine_run_id: '42',
  engine_workflow_id: 'uwuContentRepost',
  workflow_name: 'Content repost',
  status: 'running',
  started_at: '2026-11-13T10:00:00+00:00',
  finished_at: null,
  error: null,
  synced_at: '2026-11-13T10:00:00+00:00',
  progress: null,
  ...overrides,
});

const report = (seq: number, pick: ProgressReport['stages'][number]['state'] = 'running'): ProgressReport => ({
  seq,
  stages: [
    { id: 'fetch-info', expected: 20, state: 'done', elapsed: 11 },
    { id: 'pick', expected: 2, state: pick, ...(pick === 'running' ? { fraction: 0.5, elapsed: 1 } : {}) },
    { id: 'store', expected: 3, state: 'pending' },
  ],
});

/** A report as the control plane keeps it: stamped when it arrived, with the highest share it reached (above `report`'s 0.84). */
const kept = (seq: number): Row => ({ ...report(seq), receivedAt: '2026-11-13T10:00:30.000Z', floor: 0.9 });

const view = (overrides: Row = {}): Row => ({
  status: 'running',
  finishedAt: null,
  error: null,
  progress: report(5),
  clips: [],
  dropped: [],
  ...overrides,
});

const answer = (value: Row) => ({ ok: true, value });
const refusal = (error: Row) => ({ ok: false, error });
const writes = () => queriesBy(state.db, 'admin').filter((q) => q.op !== 'select');

/** Every query an action made: a write carries the caller's organization, every other query filters on it. */
function expectEveryQueryScoped(): void {
  expect(state.db.queries.length).toBeGreaterThan(0);
  for (const query of state.db.queries) {
    if (query.op === 'insert') expect((query.values as Row).org_id, query.table).toBe(ORG);
    else expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
  }
}

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [
    connection(),
    connection({ id: MAKE_CONN, engine: 'make', base_url: 'https://eu1.make.com' }),
    connection({ id: BARE_CONN, base_url: 'https://bare.shop.example.com', webhook_secret_ciphertext: null }),
    connection({ id: FOREIGN_CONN, org_id: OTHER_ORG, base_url: 'https://n8n.other.example.com' }),
  ];
  state.db.tables.workflow_installs = [];
  state.db.tables.workflow_runs = [];
  state.told.mockReset();
  state.db.unique = { workflow_runs: ['connection_id', 'engine_run_id'] };
  state.role = 'owner';
  state.hearing.mockReset().mockReturnValue({ url: 'https://dashboard.example.com/api/engine-model', pass: 'sealed(hearing)' });
  state.ready = false;
  state.published = [];
  state.revalidated = [];
  for (const fn of Object.values(state.engine)) fn.mockReset();
  // an engine with the media add-on installed, unless a test says otherwise
  state.engine.hasRunWorkflow.mockResolvedValue({ ok: true, value: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('checkClipsReady', () => {
  beforeEach(() => {
    state.role = 'viewer';
  });

  it('lets any member ask, asks the engine’s API with the connection’s own key, and answers what it said, keeping nothing', async () => {
    expect(await checkClipsReady(CONN)).toEqual({ ok: true, value: { ready: true } });
    expect(state.engine.hasRunWorkflow).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: API_KEY });

    state.engine.hasRunWorkflow.mockResolvedValueOnce({ ok: true, value: false });
    expect(await checkClipsReady(CONN)).toEqual({ ok: true, value: { ready: false } });
    expect(writes()).toHaveLength(0);
    expectEveryQueryScoped();
  });

  it('asks only of an n8n connection of the caller’s organization, and of one that cannot carry clips yet too, so setting up can say why', async () => {
    expect(await checkClipsReady(MAKE_CONN)).toEqual({ ok: false, key: NOT_N8N });
    expect(await checkClipsReady(FOREIGN_CONN)).toEqual({ ok: false, key: 'err.notFound' });
    expect(await checkClipsReady('not-a-connection')).toEqual({ ok: false, key: 'err.invalid' });
    expect(state.engine.hasRunWorkflow).not.toHaveBeenCalled();

    expect(await checkClipsReady(BARE_CONN)).toEqual({ ok: true, value: { ready: true } });
  });

  it('answers an engine that could not be asked with what it said', async () => {
    state.engine.hasRunWorkflow.mockResolvedValueOnce(refusal({ kind: 'unauthorized' }));
    expect(await checkClipsReady(CONN)).toEqual({ ok: false, key: 'engine.err.unauthorized' });
  });

  it('is paced like every call to an engine', async () => {
    for (let call = 0; call < 30; call += 1) expect((await checkClipsReady(CONN)).ok).toBe(true);
    expect(await checkClipsReady(CONN)).toEqual({ ok: false, key: 'eng.err.tooMany' });
    expect(state.engine.hasRunWorkflow).toHaveBeenCalledTimes(30);
  });
});

describe('setUpClips', () => {
  it('refuses a role that may not manage engines before any query or engine call', async () => {
    for (const role of ['member', 'viewer'] as const) {
      state.role = role;
      expect(await setUpClips(CONN)).toEqual({ ok: false, key: 'err.forbidden' });
    }
    expect(state.db.queries).toHaveLength(0);
    expect(state.engine.setRunKey).not.toHaveBeenCalled();
  });

  it('sets up only an n8n connection of the caller’s organization that has a webhook secret, before anything is sent', async () => {
    expect(await setUpClips(MAKE_CONN)).toEqual({ ok: false, key: NOT_N8N });
    // a connection made before it had a secret cannot carry a run key: setting up again would never help
    expect(await setUpClips(BARE_CONN)).toEqual({ ok: false, key: 'clips.err.reconnect' });
    expect(await setUpClips(FOREIGN_CONN)).toEqual({ ok: false, key: 'err.notFound' });
    expect(await setUpClips('not-a-connection')).toEqual({ ok: false, key: 'err.invalid' });
    expect(state.engine.hasRunWorkflow).not.toHaveBeenCalled();
    expect(state.engine.setRunKey).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it('sets nothing up on an engine without the clips workflow, before any key is written to it', async () => {
    state.engine.hasRunWorkflow.mockResolvedValue({ ok: true, value: false });
    expect(await setUpClips(CONN)).toEqual({ ok: false, key: 'clips.err.notInstalled' });
    expect(state.engine.hasRunWorkflow).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: API_KEY });
    expect(state.engine.setRunKey).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
    expect(state.published).toEqual([]);
  });

  it('says what the engine said when it could not be asked for the workflow, and writes nothing', async () => {
    state.engine.hasRunWorkflow.mockResolvedValue(refusal({ kind: 'unauthorized' }));
    expect(await setUpClips(CONN)).toEqual({ ok: false, key: 'engine.err.unauthorized' });
    expect(state.engine.setRunKey).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it('writes the key derived from the webhook secret into the engine, then keeps one install, as the service role', async () => {
    state.engine.setRunKey.mockResolvedValue({ ok: true, value: undefined });
    const res = await setUpClips(CONN);

    expect(state.engine.setRunKey).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: API_KEY }, RUN_KEY);
    const [insert, ...more] = writes();
    expect(more).toEqual([]);
    expect(insert).toMatchObject({ client: 'admin', table: 'workflow_installs', op: 'insert' });
    expect(insert?.values).toMatchObject({
      org_id: ORG,
      connection_id: CONN,
      template_id: 'content-repost',
      template_version: 1,
      engine_workflow_id: 'uwuContentRepost',
      status: 'active',
      installed_by: 'u-1',
    });
    expect(res).toEqual({ ok: true, value: { installId: (insert?.values as Row).id } });
    // the key is the engine's to keep, never ours
    expect(JSON.stringify(state.db.queries)).not.toContain(RUN_KEY);
    expect(state.published).toEqual([{ orgId: ORG, topic: 'installs' }]);
    expect(state.revalidated).toEqual(['/workflows', '/overview']);
    expectEveryQueryScoped();
  });

  it('keeps one install for a connection: setting up again writes the key again and brings the same install back', async () => {
    state.db.tables.workflow_installs = [
      install({ status: 'removed', last_error: 'gone' }),
      install({ id: OTHER_INSTALL, org_id: OTHER_ORG, status: 'removed' }),
    ];
    state.engine.setRunKey.mockResolvedValue({ ok: true, value: undefined });

    expect(await setUpClips(CONN)).toEqual({ ok: true, value: { installId: INSTALL } });
    expect(state.engine.setRunKey).toHaveBeenCalledTimes(1);
    const [update, ...more] = writes();
    expect(more).toEqual([]);
    expect(update).toMatchObject({ table: 'workflow_installs', op: 'update' });
    expect(update?.values).toEqual({ template_version: 1, engine_workflow_id: 'uwuContentRepost', status: 'active', last_error: null });
    expect(update?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', INSTALL],
    ]);
    expect(state.db.tables.workflow_installs?.find((row) => row.org_id === OTHER_ORG)?.status).toBe('removed');
    expectEveryQueryScoped();
  });

  it('takes the install another press made meanwhile, when its own insert is refused', async () => {
    state.db.unique = { workflow_installs: ['org_id', 'connection_id', 'template_id'] };
    state.db.beforeWrite = (query) => {
      if (query.table === 'workflow_installs' && query.op === 'insert') state.db.tables.workflow_installs = [install({ status: 'installing' })];
    };
    state.engine.setRunKey.mockResolvedValue({ ok: true, value: undefined });

    expect(await setUpClips(CONN)).toEqual({ ok: true, value: { installId: INSTALL } });
    expect(state.db.tables.workflow_installs).toHaveLength(1);
    expect(state.db.tables.workflow_installs?.[0]?.status).toBe('active');
    expectEveryQueryScoped();
  });

  it('brings back the live install, not a removed one made before it', async () => {
    state.db.tables.workflow_installs = [
      install({ id: OTHER_INSTALL, status: 'removed', installed_at: '2026-01-01T00:00:00Z' }),
      install({ status: 'error', installed_at: '2026-02-01T00:00:00Z' }),
    ];
    state.engine.setRunKey.mockResolvedValue({ ok: true, value: undefined });

    expect(await setUpClips(CONN)).toEqual({ ok: true, value: { installId: INSTALL } });
    expect(state.db.tables.workflow_installs.find((row) => row.id === OTHER_INSTALL)?.status).toBe('removed');
  });

  it('writes nothing when the engine refuses the key, and says what it said', async () => {
    state.engine.setRunKey.mockResolvedValue(refusal({ kind: 'forbidden', detail: 'missing scope credential:update' }));
    expect(await setUpClips(CONN)).toEqual({ ok: false, key: 'engine.err.forbidden', params: { detail: isolate('missing scope credential:update') } });
    expect(writes()).toHaveLength(0);
    expect(state.published).toEqual([]);
  });

  it('writes the key under the server’s lease on a server the company runs, and nothing once its handover has begun', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    runOnOurServer(state.db, ORG, CONN);
    state.engine.setRunKey.mockImplementationOnce(async () => {
      expect(leasesTaken(state.db)).toEqual([{ kind: 'change', outcome: null }]);
      return { ok: true, value: undefined };
    });
    expect((await setUpClips(CONN)).ok).toBe(true);
    state.engine.setRunKey.mockResolvedValueOnce(refusal({ kind: 'forbidden', detail: 'scope' }));
    await setUpClips(CONN);
    state.engine.setRunKey.mockResolvedValueOnce(refusal({ kind: 'unreachable', detail: 'timed out' }));
    await setUpClips(CONN);
    expect(leasesTaken(state.db).map((lease) => lease.outcome)).toEqual(['settled', 'settled', 'unknown']);

    state.engine.setRunKey.mockClear();
    const before = writes().length;
    runOnOurServer(state.db, ORG, CONN, 'held');
    expect(await setUpClips(CONN)).toEqual({ ok: false, key: 'err.handover' });
    expect(state.engine.setRunKey).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(before);
  });

  it('writes nothing when the installs cannot be read: a second install would be made beside the one kept', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures['workflow_installs:select'] = { code: '42P01', message: 'relation "workflow_installs" does not exist' };
    state.engine.setRunKey.mockResolvedValue({ ok: true, value: undefined });
    expect(await setUpClips(CONN)).toEqual({ ok: false, key: 'err.unexpected' });
    expect(writes()).toHaveLength(0);
  });
});

describe('startFromVideo', () => {
  const YOUTUBE = 'a0000000-0000-4000-8000-000000000003';
  const SECOND_YOUTUBE = 'a0000000-0000-4000-8000-000000000004';
  const FOREIGN_YOUTUBE = 'a0000000-0000-4000-8000-00000000f003';
  const PAGE = 'a0000000-0000-4000-8000-000000000001';
  const CHANNEL = 'UC' + 'a'.repeat(22);
  const SECOND_CHANNEL = 'UC' + 'c'.repeat(22);
  const SOURCE = 'b0000000-0000-4000-8000-000000000001';
  const SECOND_SOURCE = 'b0000000-0000-4000-8000-000000000002';
  const FOREIGN_SOURCE = 'b0000000-0000-4000-8000-00000000f001';
  const SAMPLE_VIDEO = 'sampleVid01';
  const TITLE = 'Episode 12: the shop';
  const CHOICES = { quality: 'fhd', count: 2, destinations: [] } as const;

  /** The file the owner uploaded: the very size YouTube measured. */
  const ORIGINAL = { name: 'final cut.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 };
  /** YouTube Studio's download of the same video: another size, 155 ms longer, named after the title. */
  const STUDIO = { name: 'Episode 12 the shop.mp4', sizeBytes: 90_000_000, durationMs: 1_812_500 };
  const brought = (file: Row, over: Row = {}): Row => ({ from: 'file', videoId: VIDEO, accountId: YOUTUBE, file, ...over });

  const sample = (over: Row = {}): Row => ({ videoId: SAMPLE_VIDEO, accountId: YOUTUBE, fileName: 'sample.mp4', fileSizeBytes: 734_003_200, durationMs: 1_812_345, ...over });
  const keepSample = (config: unknown): void => {
    state.db.tables.workflow_installs = [install({ config })];
  };

  const owned = (over: Row = {}): Row => ({
    videoId: VIDEO,
    channelId: CHANNEL,
    // renamed since the account's own name was last read: a run keeps the one in this answer, as old as its title
    channelTitle: 'My renamed channel',
    title: TITLE,
    live: 'none',
    privacy: 'public',
    publishedAt: '2026-12-01T10:00:00.000Z',
    file: { name: 'final cut.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
    contentDurationMs: 1_812_000,
    ...over,
  });
  const youtubeAccount = (over: Row = {}): Row => ({
    id: YOUTUBE,
    org_id: ORG,
    platform: 'youtube',
    external_id: CHANNEL,
    name: 'My channel',
    handle: null,
    parent_id: null,
    status: 'connected',
    connected_at: '2026-11-14T16:50:00.000Z',
    picture_url: null,
    token_ciphertext: 'sealed(ya29.owner)',
    token_expires_at: '2099-01-01T00:00:00.000Z',
    refresh_ciphertext: null,
    refresh_expires_at: null,
    ...over,
  });
  let rows = 0;
  /** A video the workspace keeps on a channel's list: by default the same title and length on the second channel. */
  const kept = (over: Row = {}): Row => {
    rows += 1;
    return {
      id: `c0000000-0000-4000-8000-${String(rows).padStart(12, '0')}`,
      org_id: ORG,
      source_id: SECOND_SOURCE,
      video_id: 'twinVideo01',
      title: 'Episode 12 - The Shop',
      seconds: 1812,
      eligibility: 'eligible',
      run_id: null,
      worked_at: null,
      ...over,
    };
  };

  /** Nothing reached the engine's start door, and nothing was kept, marked, queued or told. */
  const expectNothingStarted = (): void => {
    expect(state.engine.askToStart).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    expect(state.published).toEqual([]);
  };
  const keptRun = (): Row => writes().find((q) => q.table === 'workflow_runs')?.values as Row;

  beforeEach(() => {
    rows = 0;
    state.role = 'member';
    state.db.tables.workflow_installs = [install({ config: {} })];
    state.db.tables.publishing_accounts = [
      youtubeAccount(),
      youtubeAccount({ id: SECOND_YOUTUBE, external_id: SECOND_CHANNEL, name: 'My second channel' }),
      youtubeAccount({ id: PAGE, platform: 'facebook', external_id: '1234', name: 'Corner Shop' }),
      youtubeAccount({ id: FOREIGN_YOUTUBE, org_id: OTHER_ORG, name: 'Another shop' }),
    ];
    state.db.tables.source_channels = [
      { id: SOURCE, org_id: ORG, account_id: YOUTUBE },
      { id: SECOND_SOURCE, org_id: ORG, account_id: SECOND_YOUTUBE },
      { id: FOREIGN_SOURCE, org_id: OTHER_ORG, account_id: FOREIGN_YOUTUBE },
    ];
    state.db.tables.channel_videos = [];
    state.ownedVideo.mockReset().mockResolvedValue({ ok: true, value: owned() });
    state.engine.askToStart.mockResolvedValue(answer({ runId: '42' }));
  });

  it('refuses a viewer, and anything that names no video to start on, before any query or engine call', async () => {
    state.role = 'viewer';
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: false, key: 'err.forbidden' });

    state.role = 'member';
    const none: unknown[] = [
      undefined,
      null,
      'sample',
      [],
      {},
      { from: 'link', link: LINK },
      { from: 'file' },
      brought(ORIGINAL, { videoId: LINK }),
      brought(ORIGINAL, { videoId: '' }),
      brought(ORIGINAL, { accountId: 'My channel' }),
      brought(ORIGINAL, { file: null }),
      brought({ ...ORIGINAL, name: '' }),
      brought({ ...ORIGINAL, sizeBytes: 0 }),
      brought({ ...ORIGINAL, sizeBytes: '734003200' }),
      brought({ ...ORIGINAL, durationMs: Number.NaN }),
      brought({ ...ORIGINAL, durationMs: 0 }),
    ];
    for (const video of none) expect(await startFromVideo(INSTALL, video, CHOICES), JSON.stringify(video)).toEqual({ ok: false, key: 'err.invalid' });
    expect(state.db.queries).toHaveLength(0);
    expectNothingStarted();
  });

  it('starts on the original file, by its size alone, and keeps the file, the owner record and the title with the run', async () => {
    const res = await startFromVideo(INSTALL, brought(ORIGINAL), { ...CHOICES, destinations: [PAGE, FOREIGN_YOUTUBE] });

    expect(state.ownedVideo.mock.calls).toEqual([['ya29.owner', VIDEO]]);
    const record = {
      videoId: VIDEO,
      channelId: CHANNEL,
      fileName: 'final cut.mp4',
      fileSizeBytes: 734_003_200,
      durationMs: 1_812_345,
      durationSource: 'fileDetails',
      publishedAt: '2026-12-01T10:00:00.000Z',
      privacyStatus: 'public',
    };
    expect(state.hearing).toHaveBeenCalledWith(ORG, CONN);
    expect(state.engine.askToStart.mock.calls).toEqual([
      [
        { baseUrl: STORED_HOST, runKey: RUN_KEY },
        expect.stringMatching(/^start-[0-9a-f]{32}$/),
        VIDEO,
        { quality: 'fhd', count: 2 },
        { model: { url: 'https://dashboard.example.com/api/engine-model', pass: 'sealed(hearing)' }, owner: record },
      ],
    ]);
    expect(keptRun()).toMatchObject({ org_id: ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '42' });
    expect(keptRun().request).toEqual({
      v: 1,
      source: 'youtube',
      videoId: VIDEO,
      title: TITLE,
      channel: 'My renamed channel',
      quality: 'fhd',
      count: 2,
      destinations: [PAGE],
      owner: { ...record, fileName: '' },
      file: { name: 'final cut.mp4', sizeBytes: 734_003_200 },
    });
    expect(res).toEqual({ ok: true, value: { runId: keptRun().id } });
    // the run, the source lists' mark and the pipeline's job, and never the install's own config
    expect(writes().map((q) => [q.op, q.table])).toEqual([
      ['insert', 'workflow_runs'],
      ['update', 'channel_videos'],
      ['insert', 'automation_jobs'],
    ]);
    expect(writes().at(-1)?.values).toMatchObject({ org_id: ORG, trigger: 'manual', run_id: keptRun().id, settings: { format: 'clips', clips: { count: 2, hooks: true, destinations: [PAGE] } } });
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }]);
    expect(state.revalidated).toEqual(['/runs', '/overview', '/workflows']);
    expectEveryQueryScoped();
  });

  it('starts on YouTube Studio’s download: as long, and named after the title', async () => {
    state.db.tables.channel_videos = [kept({ source_id: SOURCE, video_id: VIDEO, title: TITLE })];
    expect((await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).ok).toBe(true);
    expect(keptRun().request).toMatchObject({ title: TITLE, file: { name: 'Episode 12 the shop.mp4', sizeBytes: 90_000_000 }, owner: { fileSizeBytes: 734_003_200 } });
    // the video's own row is no twin of it, and is marked worked on
    expect(state.db.tables.channel_videos[0]?.run_id).toBe(keptRun().id);
    expectEveryQueryScoped();
  });

  it('makes stories when they are asked for, and leaves the lines of clips to the render when a writer is set', async () => {
    expect((await startFromVideo(INSTALL, brought(ORIGINAL), { ...CHOICES, format: 'stories', style: 'passage', count: 9 })).ok).toBe(true);
    expect(state.engine.askToStart.mock.calls[0]?.[3]).toEqual({ format: 'stories', style: 'passage', quality: 'fhd', count: 9 });
    expect(keptRun().request).toMatchObject({ format: 'stories', style: 'passage', count: 9 });
    expect(writes().find((q) => q.table === 'automation_jobs')?.values).toMatchObject({ settings: { format: 'stories', stories: { hooks: true } } });

    state.db.tables.workflow_runs = [];
    state.db.queries.length = 0;
    state.ready = true;
    expect((await startFromVideo(INSTALL, brought(ORIGINAL), null as never)).ok).toBe(true);
    expect(state.engine.askToStart.mock.calls[1]?.[3]).toEqual({ quality: 'max', count: 3 });
    expect(writes().find((q) => q.table === 'automation_jobs')?.values).toMatchObject({ settings: { clips: { hooks: false } } });
  });

  it.each([
    ['another size, length and title', { name: 'holiday.mp4', sizeBytes: 5, durationMs: 60_000 }],
    ['the length alone', { ...STUDIO, name: 'holiday.mp4' }],
    ['the title alone, 1,001 ms too long', { ...STUDIO, durationMs: 1_813_346 }],
    ['the title, and a length the browser could not read', { ...STUDIO, durationMs: null }],
  ])('refuses a file that fits by %s, and starts and keeps nothing', async (_name, file) => {
    expect(await startFromVideo(INSTALL, brought(file), CHOICES)).toEqual({ ok: false, key: 'clips.err.fileMismatch' });
    expectNothingStarted();
  });

  describe('a Studio download when a second video could be the same one', () => {
    it.each([
      ['500 ms away on a second channel', {}],
      ['on the same channel', { source_id: SOURCE }],
      ['not public', { eligibility: 'not-public' }],
      ['whose standing nobody has read yet', { eligibility: null }],
    ])('refuses a video of the same title %s', async (_name, twin) => {
      state.db.tables.channel_videos = [kept(twin)];
      expect(await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).toEqual({ ok: false, key: 'lts.refuse.many' });
      expectNothingStarted();
      // Postgres reads `<> 'gone'` on a missing word as no match: the row would be left out, so the word is judged here
      const read = state.db.queries.find((q) => q.table === 'channel_videos');
      expect(read?.filters.map(([column]) => column)).not.toContain('eligibility');
      expectEveryQueryScoped();
    });

    it('takes 1,000 ms between the kept seconds and the file for as long, and a millisecond more for another video', async () => {
      const file = { ...STUDIO, durationMs: 1_812_000 };
      for (const seconds of [1811, 1812, 1813]) {
        state.db.tables.channel_videos = [kept({ seconds })];
        expect(await startFromVideo(INSTALL, brought(file), CHOICES), `${seconds} s`).toEqual({ ok: false, key: 'lts.refuse.many' });
      }
      expectNothingStarted();
      for (const [seconds, durationMs] of [[1811, 1_812_001], [1813, 1_811_999], [1810, 1_812_000], [1814, 1_812_000], [null, 1_812_000]]) {
        state.db.tables.workflow_runs = [];
        state.db.tables.channel_videos = [kept({ seconds })];
        expect((await startFromVideo(INSTALL, brought({ ...STUDIO, durationMs }), CHOICES)).ok, `${seconds} s against ${durationMs} ms`).toBe(true);
      }
    });

    it.each([
      ['has another title', { title: 'Episode 13: the shop' }],
      ['is gone from YouTube', { eligibility: 'gone' }],
      ['is on another organisation’s channel', { org_id: OTHER_ORG, source_id: FOREIGN_SOURCE }],
    ])('goes on when the other video %s', async (_name, other) => {
      state.db.tables.channel_videos = [kept(other)];
      expect((await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).ok).toBe(true);
      expectEveryQueryScoped();
    });

    it('goes on when the other video is on a channel no longer connected', async () => {
      state.db.tables.channel_videos = [kept()];
      state.db.tables.publishing_accounts = [youtubeAccount(), youtubeAccount({ id: SECOND_YOUTUBE, external_id: SECOND_CHANNEL, status: 'error' })];
      expect((await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).ok).toBe(true);
    });

    it('goes on with the original file: its size tells the two apart', async () => {
      state.db.tables.channel_videos = [kept()];
      expect((await startFromVideo(INSTALL, brought({ ...ORIGINAL, name: STUDIO.name }), CHOICES)).ok).toBe(true);
    });

    it('finds the twin past the most rows one read answers with', async () => {
      state.db.maxRows = 2;
      const others = Array.from({ length: 5 }, (_, i) => kept({ video_id: `otherVideo${i}`, title: `Another ${i}` }));
      state.db.tables.channel_videos = [...others, kept()];
      expect(await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).toEqual({ ok: false, key: 'lts.refuse.many' });
      expectNothingStarted();
    });

    it.each(['source_channels', 'channel_videos'])('starts nothing when %s cannot be read: a twin could be there', async (table) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      state.db.failures[`${table}:select`] = { code: '57014', message: 'canceling statement due to statement timeout' };
      expect(await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).toEqual({ ok: false, key: 'err.unexpected' });
      expectNothingStarted();
    });
  });

  it('starts only on the video YouTube says the named channel owns, whatever the file', async () => {
    state.ownedVideo.mockResolvedValue({ ok: true, value: owned({ channelId: SECOND_CHANNEL }) });
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: false, key: 'clips.err.notOnChannel' });
    state.ownedVideo.mockResolvedValue({ ok: true, value: owned({ file: null }) });
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: false, key: 'clips.err.ownerUnconfirmed' });

    state.ownedVideo.mockClear();
    expect(await startFromVideo(INSTALL, brought(ORIGINAL, { accountId: FOREIGN_YOUTUBE }), CHOICES)).toEqual({ ok: false, key: 'err.notFound' });
    expect(state.ownedVideo).not.toHaveBeenCalled();
    expectNothingStarted();
  });

  it('starts only on an active install of the caller’s organisation', async () => {
    const elsewhere = '88888888-8888-4888-8888-000000000001';
    state.db.tables.workflow_installs = [install({ status: 'removed', config: { sample: sample() } }), install({ id: elsewhere, org_id: OTHER_ORG, config: { sample: sample() } })];
    for (const id of [INSTALL, elsewhere, 'not-an-install']) {
      for (const video of [brought(ORIGINAL), { from: 'sample' }]) expect(await startFromVideo(id, video, CHOICES)).toEqual({ ok: false, key: 'clips.err.notSetUp' });
    }
    expect(state.ownedVideo).not.toHaveBeenCalled();
    expectNothingStarted();
  });

  it('starts nothing a second time while the video’s run still waits or works, and asks YouTube nothing', async () => {
    expect((await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).ok).toBe(true);
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'running' })));
    state.ownedVideo.mockClear();
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
    expect(state.ownedVideo).not.toHaveBeenCalled();
    expect(state.engine.askToStart).toHaveBeenCalledTimes(1);
  });

  it('starts nothing on an engine without the clips workflow, or where no engine could be given an address to hear the file with', async () => {
    state.engine.hasRunWorkflow.mockResolvedValueOnce({ ok: true, value: false });
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: false, key: 'clips.err.notInstalled' });
    expect(state.ownedVideo).not.toHaveBeenCalled();
    state.hearing.mockReturnValue(undefined);
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: false, key: 'clips.err.engine' });
    expectNothingStarted();
  });

  it('makes one request to YouTube, videos.list', async () => {
    const { readOwnedVideo } = await vi.importActual<typeof import('@/lib/youtube/owned-video')>('@/lib/youtube/owned-video');
    state.ownedVideo.mockImplementation(readOwnedVideo);
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url));
      const item = {
        id: VIDEO,
        snippet: { channelId: CHANNEL, title: TITLE, publishedAt: '2026-12-01T10:00:00Z', liveBroadcastContent: 'none' },
        status: { privacyStatus: 'public' },
        fileDetails: { fileName: 'final cut.mp4', fileSize: '734003200', durationMs: '1812345' },
        contentDetails: { duration: 'PT30M12S' },
      };
      return new Response(JSON.stringify({ items: [item] }), { status: 200 });
    });
    try {
      expect((await startFromVideo(INSTALL, brought(STUDIO), CHOICES)).ok).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(asked.map((url) => new URL(url)).map(({ origin, pathname }) => origin + pathname)).toEqual(['https://www.googleapis.com/youtube/v3/videos']);
    expect(keptRun().request).toMatchObject({ title: TITLE });
  });

  describe('on the workspace’s sample', () => {
    beforeEach(() => {
      keepSample({ sample: sample() });
      state.ownedVideo.mockResolvedValue({ ok: true, value: owned({ videoId: SAMPLE_VIDEO, title: 'The sample talk' }) });
    });

    it('needs nothing from the browser but the word: the video, its channel and its file come from the install', async () => {
      // what a page could try to say of it is not read
      const forged = { from: 'sample', videoId: VIDEO, accountId: FOREIGN_YOUTUBE, title: 'Forged', file: { name: 'forged.mp4', sizeBytes: 1, durationMs: 1 } };
      for (const video of [{ from: 'sample' }, forged]) {
        state.db.tables.workflow_runs = [];
        state.db.queries.length = 0;
        state.engine.askToStart.mockClear();
        state.ownedVideo.mockClear();
        expect((await startFromVideo(INSTALL, video, CHOICES)).ok).toBe(true);
        expect(state.ownedVideo.mock.calls).toEqual([['ya29.owner', SAMPLE_VIDEO]]);
        expect(state.engine.askToStart.mock.calls[0]?.[2]).toBe(SAMPLE_VIDEO);
        expect(state.engine.askToStart.mock.calls[0]?.[4]).toMatchObject({ ready: SAMPLE_VIDEO, owner: { videoId: SAMPLE_VIDEO } });
        expect(keptRun().request).toMatchObject({
          videoId: SAMPLE_VIDEO,
          title: 'The sample talk',
          channel: 'My renamed channel',
          file: { name: 'sample.mp4', sizeBytes: 734_003_200 },
          ready: true,
        });
        expect(JSON.stringify(state.db.queries)).not.toMatch(/forged/i);
        expectEveryQueryScoped();
      }
    });

    it('is held to its video like any file', async () => {
      keepSample({ sample: sample({ fileSizeBytes: 5 }) });
      expect(await startFromVideo(INSTALL, { from: 'sample' }, CHOICES)).toEqual({ ok: false, key: 'clips.err.fileMismatch' });
      keepSample({ sample: sample({ accountId: SECOND_YOUTUBE }) });
      expect(await startFromVideo(INSTALL, { from: 'sample' }, CHOICES)).toEqual({ ok: false, key: 'clips.err.notOnChannel' });
      keepSample({ sample: sample({ accountId: FOREIGN_YOUTUBE }) });
      expect(await startFromVideo(INSTALL, { from: 'sample' }, CHOICES)).toEqual({ ok: false, key: 'err.notFound' });
      expectNothingStarted();
    });

    it('says the sample is gone when the install keeps none it can read, and asks nobody anything', async () => {
      for (const config of [undefined, null, {}, { sample: null }, { sample: sample({ videoId: 'short' }) }]) {
        keepSample(config);
        expect(await startFromVideo(INSTALL, { from: 'sample' }, CHOICES)).toEqual({ ok: false, key: 'lts.sample.gone' });
      }
      expect(state.engine.hasRunWorkflow).not.toHaveBeenCalled();
      expect(state.ownedVideo).not.toHaveBeenCalled();
      expectNothingStarted();
    });

    it('says the sample is gone when its server no longer keeps it (410), and keeps nothing', async () => {
      state.engine.askToStart.mockResolvedValue(refusal({ kind: 'rejected', status: 410, detail: '{"error":"no-sample"}' }));
      expect(await startFromVideo(INSTALL, { from: 'sample' }, CHOICES)).toEqual({ ok: false, key: 'lts.sample.gone' });
      expect(writes()).toEqual([]);
      expect(state.published).toEqual([]);
    });
  });

  it('says what the start door said in words of its own, tells the engine’s, and never calls a brought file the sample', async () => {
    const said: Array<[Row, Row]> = [
      [{ kind: 'forbidden', detail: 'Authorization data is wrong!' }, { ok: false, key: 'clips.err.notSetUp' }],
      [{ kind: 'unauthorized' }, { ok: false, key: 'clips.err.notSetUp' }],
      // the engine holds the workflow (it was asked just before) and its door is missing: turned off, which no key cures
      [{ kind: 'rejected', status: 404, detail: 'The requested webhook is not registered.' }, { ok: false, key: 'clips.err.switchedOff' }],
      [{ kind: 'rejected', status: 500, detail: 'Error in workflow' }, { ok: false, key: 'clips.err.engine' }],
      [{ kind: 'rejected', status: 502, detail: '' }, { ok: false, key: 'clips.err.engine' }],
      // only a start on the sample is told the sample is gone
      [{ kind: 'rejected', status: 410, detail: 'Gone' }, { ok: false, key: 'clips.err.engine' }],
      [{ kind: 'malformed', detail: 'not JSON' }, { ok: false, key: 'clips.err.engine' }],
      [{ kind: 'unreachable', detail: 'fetch failed' }, { ok: false, key: 'engine.err.unreachable', params: { detail: isolate('fetch failed') } }],
    ];
    for (const [error, expected] of said) {
      state.engine.askToStart.mockResolvedValueOnce(refusal(error));
      expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual(expected);
    }
    expect(state.told.mock.calls).toEqual([
      ['engine.door', expect.stringContaining('HTTP 500: Error in workflow'), 'warning', { door: 'start', answered: 'HTTP 500' }],
      ['engine.door', expect.stringContaining('HTTP 502'), 'warning', { door: 'start', answered: 'HTTP 502' }],
      ['engine.door', expect.stringContaining('HTTP 410: Gone'), 'warning', { door: 'start', answered: 'HTTP 410' }],
      ['engine.door', expect.stringContaining('not JSON'), 'warning', { door: 'start', answered: 'in an unexpected shape' }],
    ]);
    expect(writes()).toEqual([]);
    expect(state.published).toEqual([]);
  });

  it('answers with the run its own first report already stored, and gives it its request', async () => {
    state.engine.askToStart.mockImplementation(async () => {
      state.db.tables.workflow_runs = [run({ status: 'queued' })];
      return answer({ runId: '42' });
    });
    expect(await startFromVideo(INSTALL, brought(ORIGINAL), CHOICES)).toEqual({ ok: true, value: { runId: RUN } });
    expect(state.db.tables.workflow_runs).toHaveLength(1);
    expect(state.db.tables.workflow_runs?.[0]).toMatchObject({ id: RUN, request: { videoId: VIDEO, file: { sizeBytes: 734_003_200 } } });
    expectEveryQueryScoped();
  });

  /** A start of the original file, with these choices over the usual ones. */
  const startWith = (choices: Row = {}) => startFromVideo(INSTALL, brought(ORIGINAL), { ...CHOICES, ...choices } as never);

  /** What an earlier start of a video kept on its run (`request.ts`). */
  const askedFor = (over: Row = {}): Row => ({
    v: 1,
    source: 'youtube',
    videoId: VIDEO,
    title: null,
    channel: null,
    quality: 'max',
    count: 3,
    destinations: [],
    ...over,
  });

  it('starts only through an install of this template, on an n8n connection', async () => {
    state.db.tables.workflow_installs = [install({ template_id: 'lead-capture', config: {} })];
    expect(await startWith()).toEqual({ ok: false, key: 'clips.err.notSetUp' });
    state.db.tables.workflow_installs = [install({ connection_id: MAKE_CONN, config: {} })];
    expect(await startWith()).toEqual({ ok: false, key: NOT_N8N });
    expectNothingStarted();
  });

  describe('a video whose run is still in the engine’s queue', () => {
    beforeEach(() => {
      state.engine.askToStart.mockResolvedValue(answer({ runId: '43' }));
    });

    it('is refused while the engine says that run still waits or works, and nothing is started', async () => {
      for (const [stored, said] of [
        ['queued', 'queued'],
        ['running', 'running'],
        ['running', 'queued'],
      ]) {
        state.db.tables.workflow_runs = [run({ status: stored, request: askedFor() })];
        state.engine.askAboutRun.mockResolvedValueOnce(answer(view({ status: said })));
        expect(await startWith()).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
      }
      // the engine is asked with the connection's own door, about the run by the engine's id for it
      expect(state.engine.askAboutRun).toHaveBeenCalledWith({ baseUrl: STORED_HOST, runKey: RUN_KEY }, '42');
      expectNothingStarted();
      expectEveryQueryScoped();
    });

    it('refuses a StoryX start behind a clips run of the video too, in words true of either kind of run', async () => {
      state.db.tables.workflow_runs = [run({ status: 'running', request: askedFor() })];
      state.engine.askAboutRun.mockResolvedValueOnce(answer(view({ status: 'running' })));
      const refused = await startWith({ format: 'stories', style: 'highlights', count: 8 });
      expect(refused).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
      expect(MESSAGES.en['clips.err.alreadyRunning']).not.toMatch(/clip|stor(y|ies)/i);
      expect(MESSAGES.ar['clips.err.alreadyRunning']).not.toMatch(/مقطع|مقاطع|قصة|قصص/);
      expectNothingStarted();
    });

    it('starts again when the engine says its kept run ended, or no longer knows it', async () => {
      const ended = [
        answer(view({ status: 'succeeded', finishedAt: '2026-11-13T10:20:00.000Z' })),
        answer(view({ status: 'failed', finishedAt: '2026-11-13T10:20:00.000Z', error: 'fetch: video-unavailable' })),
        // the engine's server was set up again since: the run left its queue with everything else
        refusal({ kind: 'rejected', status: 404, detail: 'No such run.' }),
      ];
      for (const said of ended) {
        state.db.tables.workflow_runs = [run({ status: 'running', request: askedFor() })];
        state.engine.askAboutRun.mockResolvedValueOnce(said);
        expect((await startWith()).ok).toBe(true);
      }
      expect(state.engine.askToStart).toHaveBeenCalledTimes(ended.length);
    });

    it('asks only about a run of this video kept as waiting or working on this connection of this organization', async () => {
      state.db.tables.workflow_runs = [
        run({ id: 'another-video', engine_run_id: '11', request: askedFor({ videoId: 'aBcDeFgHiJk' }) }),
        run({ id: 'ended', engine_run_id: '12', status: 'succeeded', request: askedFor() }),
        run({ id: 'failed', engine_run_id: '13', status: 'failed', request: askedFor() }),
        run({ id: 'cancelled', engine_run_id: '14', status: 'cancelled', request: askedFor() }),
        run({ id: 'another-engine', engine_run_id: '15', connection_id: MAKE_CONN, request: askedFor() }),
        run({ id: 'another-org', engine_run_id: '16', org_id: OTHER_ORG, connection_id: FOREIGN_CONN, request: askedFor() }),
        run({ id: 'no-request', engine_run_id: '17', request: null }),
        run({ id: 'unreadable-request', engine_run_id: '18', request: { videoId: VIDEO } }),
      ];
      expect((await startWith()).ok).toBe(true);
      expect(state.engine.askAboutRun).not.toHaveBeenCalled();
      expect(state.engine.askToStart).toHaveBeenCalledOnce();
    });

    it('says what the engine said when it cannot be asked about the kept run, and starts nothing', async () => {
      state.db.tables.workflow_runs = [run({ status: 'queued', request: askedFor() })];
      state.engine.askAboutRun.mockResolvedValueOnce(refusal({ kind: 'unreachable', detail: 'fetch failed' }));
      expect(await startWith()).toEqual({ ok: false, key: 'engine.err.unreachable', params: { detail: isolate('fetch failed') } });
      expectNothingStarted();
    });

    it('starts nothing when the kept runs cannot be read: a second run of the video could start beside the first', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      state.db.failures['workflow_runs:select'] = { code: '57014', message: 'canceling statement due to statement timeout' };
      expect(await startWith()).toEqual({ ok: false, key: 'err.unexpected' });
      expectNothingStarted();
    });

    describe('or one picked from the channel still waits for Google (ADR-216)', () => {
      const listed = (over: Row = {}): Row => ({ id: 'row-1', org_id: ORG, source_id: SOURCE, video_id: VIDEO, ...over });
      const pick = (over: Row = {}): Row => ({ id: 'job-1', org_id: ORG, trigger: 'manual', step: 'start', video_row_id: 'row-1', ...over });

      it('is refused until the person says to start it anyway', async () => {
        state.db.tables.channel_videos = [listed()];
        state.db.tables.automation_jobs = [pick()];
        expect(await startWith()).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
        expectNothingStarted();
        expectEveryQueryScoped();
        expect((await startWith({ evenIfRunning: true })).ok).toBe(true);
      });

      // the minute keeps the pick's run and then moves its job on: whichever is read first, the other must see it
      it('is seen when the minute starts it between the two questions', async () => {
        state.db.tables.channel_videos = [listed()];
        state.db.tables.automation_jobs = [pick()];
        state.db.afterRead = (query) => {
          if (query.table !== 'workflow_runs' && query.table !== 'automation_jobs') return;
          state.db.afterRead = undefined;
          (state.db.tables.workflow_runs ??= []).push(run({ id: OTHER_RUN, engine_run_id: '99', status: 'queued', request: askedFor() }));
          Object.assign(state.db.tables.automation_jobs![0]!, { step: 'make' });
        };
        state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'queued' })));
        expect(await startWith()).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
        expectNothingStarted();
      });

      it('is not held by a pick of another video, one past its start, or one of another workspace', async () => {
        state.db.tables.channel_videos = [listed(), listed({ id: 'row-2', video_id: 'aBcDeFgHiJk' }), listed({ id: 'row-3', org_id: OTHER_ORG })];
        state.db.tables.automation_jobs = [
          pick({ video_row_id: 'row-2' }),
          pick({ id: 'job-2', step: 'make' }),
          pick({ id: 'job-3', step: 'failed' }),
          pick({ id: 'job-4', org_id: OTHER_ORG, video_row_id: 'row-3' }),
        ];
        expect((await startWith()).ok).toBe(true);
      });

      it('starts nothing when the waiting picks cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        for (const table of ['channel_videos', 'automation_jobs']) {
          state.db.tables.channel_videos = [listed()];
          state.db.failures = { [`${table}:select`]: { code: '57014', message: 'canceling statement due to statement timeout' } };
          expect(await startWith(), table).toEqual({ ok: false, key: 'err.unexpected' });
        }
        expectNothingStarted();
      });
    });

    describe('once the person has said to start it anyway', () => {
      const anyway = (choices: Row = {}) => startWith({ ...choices, evenIfRunning: true });

      beforeEach(() => {
        state.db.tables.workflow_runs = [run({ status: 'running', request: askedFor() })];
        state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'running' })));
      });

      it('starts the second run as any other, clips or stories, and keeps nothing of the word itself', async () => {
        const res = await anyway();
        expect(state.engine.askToStart.mock.calls.map((call) => call.slice(2, 4))).toEqual([[VIDEO, { quality: 'fhd', count: 2 }]]);
        expect(keptRun()).toMatchObject({ org_id: ORG, engine_run_id: '43', request: { videoId: VIDEO, title: TITLE } });
        expect(res).toEqual({ ok: true, value: { runId: keptRun().id } });
        expect(state.db.tables.workflow_runs).toHaveLength(2);
        expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }]);
        expect(JSON.stringify(state.db.queries)).not.toContain('evenIfRunning');
        expectEveryQueryScoped();

        state.engine.askToStart.mockResolvedValue(answer({ runId: '44' }));
        expect((await anyway({ format: 'stories', style: 'passage', count: 9 })).ok).toBe(true);
        expect(state.engine.askToStart.mock.calls[1]?.[3]).toMatchObject({ format: 'stories', count: 9 });
      });

      it('starts it where the engine could not have said whether the first still works', async () => {
        state.engine.askAboutRun.mockResolvedValue(refusal({ kind: 'unreachable', detail: 'fetch failed' }));
        expect((await anyway()).ok).toBe(true);
      });

      it('takes nothing but the boolean for that word', async () => {
        for (const word of [false, 'true', 'yes', 1, {}, [true], null, undefined]) {
          expect(await startWith({ evenIfRunning: word }), JSON.stringify(word)).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
        }
        expectNothingStarted();
      });

      it('still holds the start to every other check', async () => {
        state.role = 'viewer';
        expect(await anyway()).toEqual({ ok: false, key: 'err.forbidden' });
        state.role = 'member';
        state.engine.hasRunWorkflow.mockResolvedValueOnce({ ok: true, value: false });
        expect(await anyway()).toEqual({ ok: false, key: 'clips.err.notInstalled' });
        state.ownedVideo.mockResolvedValueOnce({ ok: true, value: owned({ channelId: SECOND_CHANNEL }) });
        expect(await anyway()).toEqual({ ok: false, key: 'clips.err.notOnChannel' });
        const another = { name: 'holiday.mp4', sizeBytes: 5, durationMs: 60_000 };
        expect(await startFromVideo(INSTALL, brought(another), { ...CHOICES, evenIfRunning: true })).toEqual({ ok: false, key: 'clips.err.fileMismatch' });
        expect(await startFromVideo(INSTALL, { from: 'sample' }, { ...CHOICES, evenIfRunning: true })).toEqual({ ok: false, key: 'lts.sample.gone' });
        state.db.tables.workflow_installs = [install({ status: 'removed', config: {} })];
        expect(await anyway()).toEqual({ ok: false, key: 'clips.err.notSetUp' });
        expectNothingStarted();
      });
    });
  });

  describe('a start whose answer was lost (ADR-202)', () => {
    /** The media service as it is since 0.18.0: one run for each key, whatever became of the answer. */
    let begun: Map<unknown, string>;
    const begin = (key: unknown): string => {
      const known = begun.get(key) ?? String(100 + begun.size);
      begun.set(key, known);
      return known;
    };
    const lost = refusal({ kind: 'unreachable', detail: 'timed out' });
    const rows = (): Row[] => state.db.tables.workflow_runs ?? [];

    beforeEach(() => {
      begun = new Map();
      state.engine.askToStart.mockImplementation(async (_door: unknown, key: unknown) => answer({ runId: begin(key) }));
    });
    /** The next start begins its run, and its answer never comes. */
    const loseTheNextAnswer = (): void => {
      state.engine.askToStart.mockImplementationOnce(async (_door: unknown, key: unknown) => {
        begin(key);
        return lost;
      });
    };
    /** Two starts are both sent before either is answered, so neither could have seen the other's run. */
    const answerOnceBothAreSent = (): void => {
      let bothSent = (): void => undefined;
      const both = new Promise<void>((resolve) => (bothSent = resolve));
      const already = state.engine.askToStart.mock.calls.length;
      state.engine.askToStart.mockImplementation(async (_door: unknown, key: unknown) => {
        const runId = begin(key);
        if (state.engine.askToStart.mock.calls.length === already + 2) bothSent();
        await both;
        return answer({ runId });
      });
    };

    it('is the same run when the person presses again, kept once with what it was asked', async () => {
      loseTheNextAnswer();
      expect((await startWith()).ok).toBe(false);
      expect(rows()).toEqual([]);
      expect((await startWith()).ok).toBe(true);
      expect(begun.size).toBe(1);
      expect(rows()).toMatchObject([{ org_id: ORG, engine_run_id: '100', request: { videoId: VIDEO } }]);
    });

    it('is the same run though its own first report reached us meanwhile, which says nothing of its video', async () => {
      loseTheNextAnswer();
      await startWith();
      state.db.tables.workflow_runs = [run({ engine_run_id: '100', request: null })];
      expect(await startWith()).toEqual({ ok: true, value: { runId: RUN } });
      expect(begun.size).toBe(1);
      expect(rows()).toMatchObject([{ id: RUN, engine_run_id: '100', request: { videoId: VIDEO } }]);
    });

    it('begins one run for two presses at the same moment', async () => {
      answerOnceBothAreSent();
      const [first, second] = await Promise.all([startWith(), startWith()]);
      expect(first).toEqual(second);
      expect(begun.size).toBe(1);
      expect(rows()).toHaveLength(1);
    });

    it('is another run once the video’s last one is known, and for anything else asked of it', async () => {
      const started = async (choices: Row = {}): Promise<void> => {
        expect((await startWith(choices)).ok).toBe(true);
      };
      await started();
      state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'succeeded' })));
      // the same start asked for once more, after the run it began ended: the person means a second one
      await started();
      expect(begun.size).toBe(2);
      for (const choices of [{ count: 1 }, { quality: 'fast' }, { format: 'stories' }]) {
        const before = begun.size;
        state.db.tables.workflow_runs = [];
        await started(choices);
        expect(begun.size).toBe(before + 1);
      }
      state.db.tables.workflow_runs = [];
      state.ownedVideo.mockResolvedValue({ ok: true, value: owned({ videoId: ANOTHER_VIDEO }) });
      expect((await startFromVideo(INSTALL, brought(ORIGINAL, { videoId: ANOTHER_VIDEO }), CHOICES)).ok).toBe(true);
      expect([...begun.values()]).toEqual(['100', '101', '102', '103', '104', '105']);
    });

    it('is told apart by the video’s newest run, not by its first', async () => {
      state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'succeeded' })));
      const request = askedFor();
      const first = run({ status: 'succeeded', started_at: '2026-11-13T10:00:00+00:00', request });
      const second = run({ id: '77777777-7777-4777-8777-0000000000d2', engine_run_id: '52', status: 'succeeded', started_at: '2026-11-13T11:00:00+00:00', request });
      for (const known of [[first], [first, second]]) {
        state.db.tables.workflow_runs = known;
        expect((await startWith()).ok).toBe(true);
      }
      expect(begun.size).toBe(2);
    });

    describe('when the person said to start it anyway (ADR-216)', () => {
      const anyway = () => startWith({ evenIfRunning: true });

      beforeEach(() => {
        state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'running' })));
      });

      it('begins a second run beside the first, never the first one again', async () => {
        const first = await startWith();
        const second = await anyway();
        expect([first.ok, second.ok]).toEqual([true, true]);
        expect(second).not.toEqual(first);
        expect(begun.size).toBe(2);
        expect(rows()).toHaveLength(2);
      });

      it('begins one second run for one press delivered twice', async () => {
        await startWith();
        answerOnceBothAreSent();
        const [once, again] = await Promise.all([anyway(), anyway()]);
        expect(again).toEqual(once);
        expect(begun.size).toBe(2);
        expect(rows()).toHaveLength(2);
      });
    });
  });

  it('keeps the run under the engine’s id for it, as running, and queues its job to keep the clips as drafts (ADR-143)', async () => {
    expect((await startWith()).ok).toBe(true);
    expect(keptRun()).toMatchObject({ engine_run_id: '42', engine_workflow_id: 'uwuContentRepost', workflow_name: 'Long-To-Shorts-Workflow', status: 'running' });
    expect(keptRun().started_at).toBe(keptRun().synced_at);
    expect(writes().find((q) => q.table === 'automation_jobs')?.values).toMatchObject({
      step: 'make',
      install_id: INSTALL,
      settings: { v: 1, format: 'clips', clips: { count: 2, quality: 'fhd', locale: 'en', publish: { mode: 'drafts' } } },
    });
  });

  it('asks for the picture and the count the person chose, and for the sharpest and three when it is told anything else', async () => {
    const asked = async (choices: Row): Promise<unknown> => {
      state.engine.askToStart.mockClear();
      state.db.tables.workflow_runs = [];
      expect((await startFromVideo(INSTALL, brought(ORIGINAL), choices as never)).ok).toBe(true);
      return state.engine.askToStart.mock.calls[0]?.[3];
    };
    expect(await asked({ quality: 'fast', count: 1 })).toEqual({ quality: 'fast', count: 1 });
    expect(await asked({ quality: 'max', count: 5 })).toEqual({ quality: 'max', count: 5 });
    for (const other of ['4k', 'FAST', '', 2160, null, { quality: 'fast' }, ['fast']]) {
      expect(await asked({ quality: other })).toEqual({ quality: 'max', count: 3 });
    }
    for (const other of [0, 6, 2.5, '3', null, [3], Number.NaN]) {
      expect(await asked({ count: other })).toEqual({ quality: 'max', count: 3 });
    }
  });

  it('asks for clips as long as the person chose and keeps the length with the run; the service’s own minute, a length no run makes and stories send none (ADR-165)', async () => {
    const asked = async (choices: Row): Promise<unknown> => {
      state.engine.askToStart.mockClear();
      state.db.tables.workflow_runs = [];
      expect((await startFromVideo(INSTALL, brought(ORIGINAL), choices as never)).ok).toBe(true);
      return state.engine.askToStart.mock.calls[0]?.[3];
    };
    expect(await asked({ quality: 'fhd', count: 5, seconds: 180 })).toEqual({ quality: 'fhd', count: 5, seconds: 180 });
    expect(keptRun().request).toMatchObject({ quality: 'fhd', count: 5, seconds: 180 });
    for (const other of [60, 0, 90, 241, '180', null, [180], Number.NaN]) {
      expect(await asked({ seconds: other })).toEqual({ quality: 'max', count: 3 });
    }
    expect(await asked({ format: 'stories', seconds: 180 })).not.toHaveProperty('seconds');
  });

  it('starts stories in the style and number chosen, eight highlights unless told', async () => {
    const asked = async (choices: Row): Promise<unknown> => {
      state.engine.askToStart.mockClear();
      state.db.tables.workflow_runs = [];
      expect((await startFromVideo(INSTALL, brought(ORIGINAL), { format: 'stories', ...choices } as never)).ok).toBe(true);
      return state.engine.askToStart.mock.calls[0]?.[3];
    };
    expect(await asked({ style: 'passage', count: 9 })).toEqual({ format: 'stories', style: 'passage', quality: 'max', count: 9 });
    expect(await asked({})).toEqual({ format: 'stories', style: 'highlights', quality: 'max', count: 8 });
    for (const other of [0, 10, 2.5, '8', null]) expect(await asked({ count: other })).toMatchObject({ count: 8 });
    for (const other of ['random', 'HIGHLIGHTS', null, 3]) expect(await asked({ style: other })).toMatchObject({ style: 'highlights' });
  });

  it('starts clips, as before stories existed, for any format but stories', async () => {
    for (const other of ['clips', 'reels', '', null, 7]) {
      state.engine.askToStart.mockClear();
      state.db.tables.workflow_runs = [];
      expect((await startWith({ format: other, style: 'passage' })).ok).toBe(true);
      expect(state.engine.askToStart.mock.calls[0]?.[3]).toEqual({ quality: 'fhd', count: 2 });
    }
  });

  it.each(['clips', 'stories'])('hands a %s run the pass it hears its file with, writer or not', async (format) => {
    expect((await startWith({ format })).ok).toBe(true);
    expect(state.hearing).toHaveBeenCalledWith(ORG, CONN);
    expect(state.engine.askToStart.mock.calls[0]?.[4]).toMatchObject({ model: { url: 'https://dashboard.example.com/api/engine-model', pass: 'sealed(hearing)' } });
  });

  it('keeps this organisation’s accounts alone, each once, in the order they were named', async () => {
    const destinations = [SECOND_YOUTUBE, FOREIGN_YOUTUBE, 'a0000000-0000-4000-8000-00000000dead', PAGE, SECOND_YOUTUBE, 7];
    expect((await startWith({ destinations })).ok).toBe(true);
    expect((keptRun().request as Row).destinations).toEqual([SECOND_YOUTUBE, PAGE]);
    expectEveryQueryScoped();
  });

  it('keeps the run meant for nobody when the start names no account', async () => {
    for (const destinations of [undefined, [], 'all', { 0: PAGE }]) {
      state.db.tables.workflow_runs = [];
      state.db.queries.length = 0;
      expect((await startWith({ destinations })).ok).toBe(true);
      expect((keptRun().request as Row).destinations).toEqual([]);
    }
  });

  it('marks the video worked on in this organisation’s source lists, where no run claimed it yet (ADR-139 amendment #3)', async () => {
    const row = (over: Row): Row => ({ id: crypto.randomUUID(), org_id: ORG, video_id: VIDEO, run_id: null, worked_at: null, ...over });
    state.db.tables.channel_videos = [row({}), row({ org_id: OTHER_ORG }), row({ video_id: 'other111111' })];
    const started = await startWith();
    expect(started.ok).toBe(true);
    const [ours, theirs, otherVideo] = state.db.tables.channel_videos;
    expect(ours).toMatchObject({ run_id: started.ok ? started.value.runId : 'none', worked_at: expect.any(String) });
    expect(theirs).toMatchObject({ run_id: null });
    expect(otherVideo).toMatchObject({ run_id: null });
    expectEveryQueryScoped();
  });

  it('starts the run and tells of it when the job that follows it could not be queued', async () => {
    state.db.failures.automation_jobs = { code: '57014', message: 'timed out' };
    expect((await startWith()).ok).toBe(true);
    expect(state.told.mock.calls).toEqual([['automation.job', expect.stringContaining('could not be queued'), 'error', { step: 'queue', why: expect.any(String) }]]);
  });

  it('still answers the run when its request cannot be written to the row a report made, and says so in the log', async () => {
    const logged = serverLog();
    state.db.tables.workflow_runs = [run({ status: 'queued' })];
    state.db.failures['workflow_runs:update'] = { code: '42703', message: 'column "request" does not exist' };
    expect(await startWith()).toEqual({ ok: true, value: { runId: RUN } });
    expect(logged()).toContain('what a run was asked to do');
  });

  describe('on a server the company runs (ADR-199)', () => {
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      runOnOurServer(state.db, ORG, CONN);
    });

    it('starts the run under the server’s lease, and settles it once the run’s row is kept', async () => {
      state.engine.askToStart.mockImplementation(async () => {
        expect(leasesTaken(state.db)).toEqual([{ kind: 'run', outcome: null }]);
        return answer({ runId: '42' });
      });
      state.db.functions.ops_start_close = () => {
        expect(state.db.tables.workflow_runs).toHaveLength(1);
        return { data: 'closed', error: null };
      };

      expect((await startWith()).ok).toBe(true);

      expect(leasesTaken(state.db)).toEqual([{ kind: 'run', outcome: 'settled' }]);
      expectEveryQueryScoped();
    });

    it('starts nothing once the server’s handover has begun, and says so', async () => {
      runOnOurServer(state.db, ORG, CONN, 'held');

      expect(await startWith()).toEqual({ ok: false, key: 'err.handover' });

      expect(state.engine.askToStart).not.toHaveBeenCalled();
      expect(writes()).toHaveLength(0);
      expect(state.published).toEqual([]);
    });

    it('settles the lease of a start the engine refused, and keeps as unknown one it never answered', async () => {
      state.engine.askToStart.mockResolvedValueOnce(refusal({ kind: 'forbidden', detail: 'wrong' }));
      await startWith();
      state.engine.askToStart.mockResolvedValueOnce(refusal({ kind: 'unreachable', detail: 'timed out' }));
      await startWith();

      expect(leasesTaken(state.db)).toEqual([
        { kind: 'run', outcome: 'settled' },
        { kind: 'run', outcome: 'unknown' },
      ]);
    });

    it('keeps the lease as unknown when the run started and its row could not be kept', async () => {
      state.engine.askToStart.mockResolvedValue(answer({ runId: '42' }));
      state.db.failures['workflow_runs:insert'] = { code: '57014', message: 'timed out' };

      expect((await startWith()).ok).toBe(false);

      expect(leasesTaken(state.db)).toEqual([{ kind: 'run', outcome: 'unknown' }]);
    });
  });

  it('keeps the listed length, and says it was listed, when the owner’s details carry only the size', async () => {
    state.ownedVideo.mockResolvedValue({ ok: true, value: owned({ file: { name: 'final cut.mp4', sizeBytes: 734_003_200, durationMs: null }, contentDurationMs: 2_777_000 }) });
    expect((await startWith()).ok).toBe(true);
    expect((keptRun().request as Row).owner).toMatchObject({ fileSizeBytes: 734_003_200, durationMs: 2_777_000, durationSource: 'contentDetails' });
  });

  it.each([
    ['a size of zero and no length', { file: { name: 'a.mp4', sizeBytes: 0, durationMs: null }, contentDurationMs: null }],
    ['a length of zero and no size', { file: { name: 'a.mp4', sizeBytes: null, durationMs: 0 }, contentDurationMs: 0 }],
    ['no measurement at all', { file: { name: 'a.mp4', sizeBytes: null, durationMs: null }, contentDurationMs: null }],
  ])('starts nothing and keeps nothing for %s', async (_name, video) => {
    state.ownedVideo.mockResolvedValue({ ok: true, value: owned(video) });
    expect(await startWith()).toEqual({ ok: false, key: 'clips.err.ownerUnconfirmed' });
    expectNothingStarted();
  });
});

describe('readClips', () => {
  beforeEach(() => {
    // a role that may sync runs keeps what the engine says of one; a viewer only looks (below)
    state.role = 'member';
    state.db.tables.workflow_installs = [install()];
  });

  it('lets a viewer look, and keeps nothing of what the engine said: keeping it is a sync’s, which a viewer may not start', async () => {
    state.role = 'viewer';
    state.db.tables.workflow_runs = [run({ progress: kept(3) })];
    state.engine.askAboutRun.mockResolvedValue(
      answer(view({ status: 'failed', finishedAt: '2026-11-13T10:02:00.000Z', error: 'fetch-info: video-unavailable', progress: report(6, 'failed') })),
    );
    const res = await readClips(RUN);

    expect(writes()).toHaveLength(0);
    expect(state.published).toEqual([]);
    expect(state.db.tables.workflow_runs?.[0]).toMatchObject({ status: 'running', progress: { seq: 3 } });
    // the page still gets the engine's word, its report folded into what the run holds
    expect(res).toMatchObject({ ok: true, value: { status: 'failed', error: 'fetch-info: video-unavailable', progress: { seq: 6, floor: 0.9 } } });
    expectEveryQueryScoped();
  });

  it('says what a run was asked to make, and whether its server made it: one older than stories makes clips (StoryX)', async () => {
    const stories = { v: 1, source: 'youtube', videoId: 'aBcDeFgHiJ3', title: null, channel: null, quality: 'max', format: 'stories', style: 'passage', count: 8, destinations: [] };
    state.db.tables.workflow_runs = [run({ request: stories })];
    const ended = { status: 'succeeded', finishedAt: '2026-11-13T10:02:00.000Z', progress: report(9, 'done') };
    state.engine.askAboutRun.mockResolvedValue(answer(view({ ...ended, format: 'stories' })));
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { format: 'stories', madeAsAsked: true } });
    state.engine.askAboutRun.mockResolvedValue(answer(view(ended)));
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { format: 'stories', madeAsAsked: false } });
  });

  it('says where a stories run’s newest burn of its hook lines is, and which burn’s stories are shown (ADR-141 #3)', async () => {
    const stories = { v: 1, source: 'youtube', videoId: 'aBcDeFgHiJ3', title: null, channel: null, quality: 'max', format: 'stories', style: 'passage', count: 8, destinations: [] };
    const ended = { status: 'succeeded', finishedAt: '2026-11-13T10:02:00.000Z', progress: report(9, 'done'), format: 'stories' };
    const burnRow = (id: string, engineRunId: string, status: string, startedAt: string): Row =>
      run({ id, engine_run_id: engineRunId, status, started_at: startedAt, finished_at: status === 'running' ? null : startedAt, request: { v: 1, hooksOf: RUN, written: 8, plain: 0 } });
    const DONE = '77777777-7777-4777-8777-0000000000d1';
    const WORKING = '77777777-7777-4777-8777-0000000000d2';
    state.db.tables.workflow_runs = [run({ request: stories, status: 'succeeded' })];
    state.engine.askAboutRun.mockResolvedValue(answer(view(ended)));
    // never burned: nothing to say
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { hooks: null } });

    state.db.tables.workflow_runs.push(burnRow(DONE, '50', 'succeeded', '2026-11-13T11:00:00+00:00'), burnRow(WORKING, '51', 'running', '2026-11-13T12:00:00+00:00'));
    state.engine.askAboutRun.mockImplementation(async (_door: unknown, runId: string) =>
      runId === '51' ? answer(view({ status: 'running', progress: { seq: 2, stages: [{ id: 'burn', expected: 160, state: 'running', fraction: 0.5, elapsed: 80 }] } })) : answer(view(ended)),
    );
    // a burn at work is asked of the engine, and the stories shown stay the last burn that succeeded
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { hooks: { status: 'running', shown: DONE } } });

    state.engine.askAboutRun.mockImplementation(async (_door: unknown, runId: string) =>
      runId === '51' ? answer(view({ status: 'succeeded', finishedAt: '2026-11-13T12:03:00.000Z', progress: null })) : answer(view(ended)),
    );
    // once it ended its stories are the ones shown, and what the engine said is kept on its row
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { hooks: { status: 'succeeded', shown: WORKING, progress: null } } });
    expect(state.db.tables.workflow_runs.find((row) => row.id === WORKING)?.status).toBe('succeeded');
    expectEveryQueryScoped();
  });

  it('says where a clips run’s newest burn of its hook lines is too, and which burn’s clips are shown (ADR-152)', async () => {
    const clips = { v: 1, source: 'youtube', videoId: 'aBcDeFgHiJ3', title: null, channel: null, quality: 'max', count: 3, destinations: [] };
    const ended = { status: 'succeeded', finishedAt: '2026-11-13T10:02:00.000Z', progress: report(9, 'done') };
    const DONE = '77777777-7777-4777-8777-0000000000d3';
    state.db.tables.workflow_runs = [
      run({ request: clips, status: 'succeeded' }),
      run({ id: DONE, engine_run_id: '52', status: 'succeeded', started_at: '2026-11-13T11:00:00+00:00', finished_at: '2026-11-13T11:02:00+00:00', request: { v: 1, hooksOf: RUN, written: 3, plain: 0 } }),
    ];
    state.engine.askAboutRun.mockResolvedValue(answer(view(ended)));
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { format: 'clips', hooks: { status: 'succeeded', shown: DONE } } });
    expectEveryQueryScoped();
  });

  it('reads a run that kept no request as a clips run, made as asked', async () => {
    state.db.tables.workflow_runs = [run()];
    state.engine.askAboutRun.mockResolvedValue(answer(view()));
    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { format: 'clips', madeAsAsked: true } });
  });

  it('opens no server check: it goes through the same engine workflow, so it is linked to the same install', async () => {
    const check = {
      seq: 4,
      receivedAt: '2026-11-13T10:00:30.000Z',
      floor: 0.1,
      stages: [
        { id: 'tools', expected: 2, state: 'done', elapsed: 1 },
        { id: 'encode', expected: 40, state: 'running', fraction: 0.2, elapsed: 8 },
      ],
    };
    state.db.tables.workflow_runs = [run({ progress: check })];
    expect(await readClips(RUN)).toEqual({ ok: false, key: 'clips.err.notFound' });
    expect(state.engine.askAboutRun).not.toHaveBeenCalled();
  });

  it('takes a run the engine says is a server check for none, before keeping a word of it', async () => {
    state.db.tables.workflow_runs = [run()];
    const checkReport = { seq: 9, stages: [{ id: 'tools', expected: 2, state: 'done' }, { id: 'encode', expected: 40, state: 'failed' }] };
    state.engine.askAboutRun.mockResolvedValue(
      answer(view({ status: 'failed', finishedAt: '2026-11-13T10:02:00.000Z', error: 'encode: the encoder stopped', progress: checkReport })),
    );
    expect(await readClips(RUN)).toEqual({ ok: false, key: 'clips.err.notFound' });
    expect(writes()).toHaveLength(0);
  });

  it('finds only a run of this template in the caller’s organization, and asks the engine nothing about any other', async () => {
    const leadInstall = '66666666-6666-4666-8666-000000000002';
    const ids = ['77777777-7777-4777-8777-000000000002', '77777777-7777-4777-8777-000000000003', '77777777-7777-4777-8777-000000000004'];
    state.db.tables.workflow_installs = [install(), install({ id: leadInstall, template_id: 'lead-capture' })];
    state.db.tables.workflow_runs = [
      run({ id: ids[0], org_id: OTHER_ORG }),
      run({ id: ids[1], install_id: null, engine_run_id: '43' }),
      run({ id: ids[2], install_id: leadInstall, engine_run_id: '44' }),
    ];
    for (const id of [...ids, RUN, 'not-a-run']) {
      expect(await readClips(id)).toEqual({ ok: false, key: 'clips.err.notFound' });
    }
    expect(state.engine.askAboutRun).not.toHaveBeenCalled();
    // a run with no install is not looked up as though it had one
    expect(state.db.queries.filter((q) => q.table === 'workflow_installs').map((q) => q.filters.find(([column]) => column === 'id')?.[2])).toEqual([leadInstall]);
  });

  it('lets any member look, asks the run door with the engine’s id for the run, and answers what the page shows', async () => {
    state.db.tables.workflow_runs = [run({ status: 'succeeded', finished_at: '2026-11-13T10:21:00+00:00', progress: kept(9) })];
    state.engine.askAboutRun.mockResolvedValue(
      answer(
        view({
          status: 'succeeded',
          finishedAt: '2026-11-13T10:21:00.000Z',
          progress: report(12, 'done'),
          // whatever else a clip carries never reaches the page
          clips: [
            { n: 1, seconds: 74.2, bytes: 31_457_280, checks: ['loudness-off'], preview: true, file: 'clip-1.mp4', from: 120.5 },
            { n: 3, seconds: 61, bytes: 20_000_000, checks: [] },
          ],
          dropped: [{ n: 2, stage: 'inspect', why: 'black-picture', path: '/data/runs/42' }],
        }),
      ),
    );

    expect(await readClips(RUN)).toEqual({
      ok: true,
      value: {
        status: 'succeeded',
        progress: null,
        error: null,
        clips: [
          { n: 1, seconds: 74.2, bytes: 31_457_280, checks: ['loudness-off'], preview: true },
          // a clip the engine said nothing of a small copy for has none to play
          { n: 3, seconds: 61, bytes: 20_000_000, checks: [], preview: false },
        ],
        dropped: [{ n: 2, stage: 'inspect', why: 'black-picture' }],
        // a run that kept no request made clips, as it was asked to
        format: 'clips',
        madeAsAsked: true,
        // and has no hook lines to burn
        hooks: null,
      },
    });
    expect(state.engine.askAboutRun).toHaveBeenCalledWith({ baseUrl: STORED_HOST, runKey: RUN_KEY }, '42');
    // the same moment, written by Postgres and by the engine: nothing changed, nothing is written
    expect(writes()).toHaveLength(0);
    expect(state.published).toEqual([]);
    expectEveryQueryScoped();
  });

  it('says which clips had their hook line drawn in their own render, so the gallery offers no second one (ADR-166)', async () => {
    state.db.tables.workflow_runs = [run({ status: 'succeeded', finished_at: '2026-11-13T10:21:00+00:00', progress: kept(9) })];
    state.engine.askAboutRun.mockResolvedValue(
      answer(
        view({
          status: 'succeeded',
          finishedAt: '2026-11-13T10:21:00.000Z',
          progress: report(12, 'done'),
          clips: [
            { n: 1, seconds: 180.1, bytes: 145_502_811, checks: [], preview: true, hooked: true },
            { n: 2, seconds: 183.7, bytes: 149_610_169, checks: [], preview: true },
          ],
        }),
      ),
    );

    const read = await readClips(RUN);
    expect(read.ok ? read.value.clips : null).toEqual([
      { n: 1, seconds: 180.1, bytes: 145_502_811, checks: [], preview: true, hooked: true },
      { n: 2, seconds: 183.7, bytes: 149_610_169, checks: [], preview: true },
    ]);
  });

  it('keeps a run’s new status, end and error on its row with its newer report, and tells the open pages', async () => {
    state.db.tables.workflow_runs = [run()];
    state.engine.askAboutRun.mockResolvedValue(
      answer(view({ status: 'failed', finishedAt: '2026-11-13T10:02:00.000Z', error: 'fetch-info: video-unavailable', progress: report(6, 'failed') })),
    );
    const res = await readClips(RUN);

    const [update, ...more] = writes();
    expect(more).toEqual([]);
    expect(update).toMatchObject({ client: 'admin', table: 'workflow_runs', op: 'update' });
    expect(update?.values).toMatchObject({ status: 'failed', finished_at: '2026-11-13T10:02:00.000Z', error: 'fetch-info: video-unavailable' });
    expect((update?.values as Row).progress).toMatchObject({ seq: 6, stages: report(6, 'failed').stages });
    // an end is always taken; the report only while the run still holds none
    expect(update?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', RUN],
      ['progress->seq', 'is', null],
    ]);
    expect(res).toMatchObject({ ok: true, value: { status: 'failed', error: 'fetch-info: video-unavailable', progress: { seq: 6 } } });
    expect(state.published).toEqual([{ orgId: ORG, topic: 'runs' }]);
    expect(state.revalidated).toEqual(['/runs', '/overview']);
    // the write that ends it is where its failure is told, once: read again, nothing changed (ADR-203)
    await readClips(RUN);
    expect(state.told.mock.calls).toEqual([['run.failed', `[runs] run ${RUN} failed on its server: fetch-info: video-unavailable`, 'warning', { why: 'video-unavailable' }]]);
    expectEveryQueryScoped();
  });

  it('writes a run that has not ended only while it has not, and its report only while the stored one is the one read', async () => {
    state.db.tables.workflow_runs = [run({ status: 'running', progress: kept(3) })];
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'queued', progress: report(5) })));
    await readClips(RUN);

    const [update] = writes();
    // the newer report, folded into what the run held: its share never falls below the highest it reached
    expect(update?.values).toMatchObject({ status: 'queued', finished_at: null, error: null, progress: { seq: 5, floor: 0.9 } });
    expect(update?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['id', 'eq', RUN],
      ['finished_at', 'is', null],
      ['progress->seq', 'eq', 3],
    ]);
  });

  it('takes the media service’s own words for why a run failed over what was kept before', async () => {
    state.db.tables.workflow_runs = [
      run({ status: 'failed', finished_at: '2026-11-13T13:00:00+00:00', error: 'The run did not report its end in time' }),
    ];
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'failed', finishedAt: '2026-11-13T13:00:00.000Z', error: 'render: unexpected' })));
    await readClips(RUN);

    const [update] = writes();
    expect(update?.values).toMatchObject({ status: 'failed', error: 'render: unexpected' });
    // its failure was told when it was first known
    expect(state.told).not.toHaveBeenCalled();
  });

  it('never takes a run that ended back to running', async () => {
    state.db.tables.workflow_runs = [run({ status: 'succeeded', finished_at: '2026-11-13T10:21:00+00:00' })];
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'running' })));
    const res = await readClips(RUN);

    expect(writes()).toHaveLength(0);
    expect(state.db.tables.workflow_runs?.[0]?.status).toBe('succeeded');
    expect(res).toMatchObject({ ok: true, value: { status: 'running' } });
  });

  it('lets a run event that landed between the read and the write win', async () => {
    state.db.tables.workflow_runs = [run({ status: 'running', progress: kept(3) })];
    state.db.beforeWrite = () => {
      const stored = state.db.tables.workflow_runs?.[0];
      if (stored) stored.progress = kept(8);
    };
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'queued', progress: report(5) })));
    const res = await readClips(RUN);

    expect(state.db.tables.workflow_runs?.[0]).toMatchObject({ status: 'running', progress: { seq: 8 } });
    expect(state.published).toEqual([]);
    expect(res).toMatchObject({ ok: true, value: { status: 'queued', progress: { seq: 5 } } });
  });

  it('writes no report where the database has no column for one, and still answers it', async () => {
    const withoutProgress = run();
    delete withoutProgress.progress;
    state.db.tables.workflow_runs = [withoutProgress];
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'queued', progress: report(5) })));
    const res = await readClips(RUN);

    const [update] = writes();
    expect(update?.values).not.toHaveProperty('progress');
    expect(update?.filters.map(([column]) => column)).not.toContain('progress->seq');
    expect(res).toMatchObject({ ok: true, value: { status: 'queued', progress: { seq: 5 } } });
  });

  it('writes nothing when only the report moved on, and answers the newer one', async () => {
    state.db.tables.workflow_runs = [run({ status: 'running', progress: kept(3) })];
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'running', progress: report(5) })));
    const res = await readClips(RUN);

    expect(writes()).toHaveLength(0);
    expect(res).toMatchObject({ ok: true, value: { status: 'running', progress: { seq: 5, floor: 0.9 } } });
  });

  it('still answers the page when the database refuses the write, and says so in the log', async () => {
    const logged = serverLog();
    state.db.tables.workflow_runs = [run()];
    state.db.failures['workflow_runs:update'] = { code: '23514', message: 'new row violates check constraint' };
    state.engine.askAboutRun.mockResolvedValue(answer(view({ status: 'queued' })));

    expect(await readClips(RUN)).toMatchObject({ ok: true, value: { status: 'queued' } });
    expect(logged()).toContain('keeping what the engine said of a run failed: 23514');
    expect(state.published).toEqual([]);
  });

  it('says what the run door said in words of its own, tells the media service’s, and keeps nothing', async () => {
    state.db.tables.workflow_runs = [run()];
    const said: Array<[Row, Row]> = [
      [{ kind: 'rejected', status: 404, detail: '{"error":"not-found"}' }, { ok: false, key: 'clips.err.notFound' }],
      [{ kind: 'forbidden', detail: 'Authorization data is wrong!' }, { ok: false, key: 'clips.err.notSetUp' }],
      [{ kind: 'rejected', status: 500, detail: 'media service: /data/runs/42 is not writable' }, { ok: false, key: 'clips.err.engine' }],
      [{ kind: 'malformed', detail: 'unexpected shape' }, { ok: false, key: 'clips.err.engine' }],
      [{ kind: 'unreachable', detail: 'fetch failed' }, { ok: false, key: 'engine.err.unreachable', params: { detail: isolate('fetch failed') } }],
    ];
    for (const [error, expected] of said) {
      state.engine.askAboutRun.mockResolvedValueOnce(refusal(error));
      expect(await readClips(RUN)).toEqual(expected);
    }
    expect(state.told.mock.calls).toEqual([
      ['engine.door', expect.stringContaining('/data/runs/42 is not writable'), 'warning', { door: 'view', answered: 'HTTP 500' }],
      ['engine.door', expect.stringContaining('unexpected shape'), 'warning', { door: 'view', answered: 'in an unexpected shape' }],
    ]);
    expect(writes()).toHaveLength(0);
  });
});

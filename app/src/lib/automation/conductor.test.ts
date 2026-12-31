import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { leasesTaken, runOnOurServer } from '@/test/start-journal';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const AUTOMATION = '33333333-3333-4333-8333-333333333333';
const VIDEO_ROW = '44444444-4444-4444-8444-444444444444';
const JOB = '55555555-5555-4555-8555-555555555555';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const CONN = '77777777-7777-4777-8777-777777777777';
const PAGE = '88888888-8888-4888-8888-888888888888';
const INSTAGRAM = '99999999-9999-4999-8999-999999999999';
const TIKTOK = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = Date.parse('2026-11-28T12:00:00.000Z');
const MINUTE = 60_000;
/** A start's key, as `startKey` makes one. */
const START_KEY = /^start-[0-9a-f]{32}$/;
const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'k' };

const state = vi.hoisted(() => ({
  start: vi.fn(),
  view: vi.fn(),
  burn: vi.fn(),
  publish: vi.fn(),
  lines: vi.fn(),
  door: vi.fn(),
  files: vi.fn(),
  live: vi.fn(),
  told: vi.fn(),
  writeClips: vi.fn(),
  accounts: {} as Record<string, unknown>,
  takes: 'link' as 'link' | 'owner-file',
}));
const db: { current: FakeDatabase } = { current: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(db.current, 'admin') }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askToStart: state.start,
  askAboutRun: state.view,
  askToBurn: state.burn,
}));
vi.mock('@/lib/publishing/run-door', () => ({ openConnectionDoor: state.door, filesRunOf: state.files }));
vi.mock('@/lib/publishing/publisher', async () => (await import('@/test/start-journal')).publisherOf(state.publish));
vi.mock('@/lib/publishing/accounts', () => ({ reachAccount: async (_org: string, id: string) => state.accounts[id] ?? { ok: false, key: 'err.notFound' } }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: state.told }));
vi.mock('@/lib/live/publish', () => ({ publishLive: state.live }));
vi.mock('./hooks', () => ({ writeLinesFor: state.lines }));
// the clips branch is tested at this seam in `conductor-clips.test.ts`; here only whether a job reaches it
vi.mock('./clips-steps', async (importOriginal) => ({ ...(await importOriginal<typeof import('./clips-steps')>()), writeClips: state.writeClips, scheduleClips: vi.fn() }));
vi.mock('@/lib/templates/content-repost/sources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/sources')>()),
  get YOUTUBE_TAKES() {
    return state.takes;
  },
}));

const { advanceJob, CLAIM_MS, RETRY_AFTER_MS, WAIT_BURN_MS, WAIT_RUN_MS } = await import('./conductor');
const { SLOT_LEAD_MS } = await import('./settings');

/**
 * Full StoryX's conductor at its seam (ADR-139, ADR-141): one job moved one step per call, with no person present.
 * The engine, the publisher, the writer and the accounts are fakes that record what they were asked; the database is
 * the in-memory Supabase, so every write can be read back and every query's organisation checked.
 */

const settings = (overrides: Row = {}): Row => ({
  v: 1,
  style: 'passage',
  count: 3,
  quality: 'fast',
  hooks: true,
  destinations: [PAGE, INSTAGRAM, TIKTOK],
  stories: { facebook: { aiLabel: false }, instagram: { aiLabel: true } },
  publish: { mode: 'timeline', firstAt: '2026-11-29T09:00:00.000Z', gapMinutes: 60 },
  ...overrides,
});

const job = (overrides: Row = {}): Row => ({
  id: JOB,
  org_id: ORG,
  automation_id: AUTOMATION,
  video_row_id: VIDEO_ROW,
  step: 'start',
  run_id: null,
  burn_run_id: null,
  attempts: 0,
  next_at: new Date(NOW - MINUTE).toISOString(),
  claimed_until: null,
  last_error: null,
  updated_at: '2026-11-28T11:00:00.000Z',
  ...overrides,
});

const view = (overrides: Row = {}) => ({
  ok: true,
  value: {
    status: 'succeeded',
    finishedAt: '2026-11-28T11:58:00.000Z',
    error: null,
    progress: null,
    dropped: [],
    format: 'stories',
    clips: [
      { n: 2, seconds: 28, bytes: 2000, checks: [], preview: true },
      { n: 1, seconds: 30, bytes: 1000, checks: [], preview: true },
      { n: 3, seconds: 75, bytes: 3000, checks: [], preview: true },
    ],
    ...overrides,
  },
});

const theJob = () => db.current.tables.automation_jobs?.[0] ?? {};

beforeEach(() => {
  state.takes = 'link';
  db.current = fakeDatabase();
  db.current.unique = { workflow_runs: ['org_id', 'connection_id', 'engine_run_id'] };
  db.current.tables.automation_jobs = [job()];
  db.current.tables.automations = [
    { id: AUTOMATION, org_id: ORG, install_id: INSTALL, source_id: 's', format: 'stories', settings: settings(), enabled: true, rights_by: OWNER, created_by: OWNER, last_slot_at: null, updated_at: '2026-11-28T10:00:00.000Z' },
  ];
  db.current.tables.channel_videos = [{ id: VIDEO_ROW, org_id: ORG, video_id: 'v1aaaaaaaaa', title: 'A long talk', eligibility: 'eligible', run_id: null, worked_at: null }];
  db.current.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN }];
  db.current.tables.workflow_runs = [];
  for (const fn of [state.start, state.view, state.burn, state.publish, state.lines, state.door, state.files, state.live, state.told, state.writeClips]) fn.mockReset();
  state.door.mockResolvedValue(DOOR);
  // no burn of hook lines succeeded: the run's own files go out
  state.files.mockImplementation(async (_org: string, _run: string, _connection: string, own: string) => own);
  state.start.mockResolvedValue({ ok: true, value: { runId: '42' } });
  state.burn.mockResolvedValue({ ok: true, value: { runId: '43' } });
  state.view.mockResolvedValue(view());
  state.lines.mockResolvedValue({ written: 1, lines: [{ n: 1, hook: 'سطر', destination: 'التكملة' }, { n: 2, hook: '', destination: 'التكملة' }] });
  state.publish.mockImplementation(async (_who: unknown, account: { id: string }) => ({ accountId: account.id, status: 'scheduled', key: null }));
  state.accounts = {
    [PAGE]: { id: PAGE, platform: 'facebook', externalId: '1', name: 'Page', handle: null, token: 't', parentId: null },
    [INSTAGRAM]: { id: INSTAGRAM, platform: 'instagram', externalId: '2', name: 'ig', handle: 'ig', token: 't', parentId: PAGE },
    [TIKTOK]: { id: TIKTOK, platform: 'tiktok', externalId: '3', name: 'tt', handle: 'tt', token: 't', parentId: null },
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function expectEveryQueryScoped(): void {
  for (const query of db.current.queries) {
    if (query.op === 'insert') expect((query.values as Row).org_id, query.table).toBe(ORG);
    else expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
  }
}

describe('advanceJob: holding a job', () => {
  it('does nothing for a job not due yet, one that is done, one another delivery holds, or another organisation’s', async () => {
    for (const row of [
      job({ next_at: new Date(NOW + MINUTE).toISOString() }),
      job({ step: 'done' }),
      job({ step: 'failed' }),
      job({ claimed_until: new Date(NOW + MINUTE).toISOString() }),
      job({ org_id: OTHER_ORG }),
    ]) {
      db.current.tables.automation_jobs = [row];
      expect(await advanceJob(ORG, JOB, NOW)).toBeNull();
    }
    expect(state.start).not.toHaveBeenCalled();
  });

  it('starts nothing when another delivery took the job between the read and the claim', async () => {
    db.current.beforeWrite = (query) => {
      if (query.table === 'automation_jobs' && query.op === 'update') {
        theJob().updated_at = '2026-11-28T11:59:00.000Z';
        db.current.beforeWrite = undefined;
      }
    };
    expect(await advanceJob(ORG, JOB, NOW)).toBeNull();
    expect(state.start).not.toHaveBeenCalled();
  });
});

describe('advanceJob: a delivery that outlived its hold (BUG-63)', () => {
  it('writes nothing over the job once another delivery took it after the hold ended', async () => {
    const later = new Date(NOW + CLAIM_MS + MINUTE).toISOString();
    state.start.mockImplementation(async () => {
      // the step outlives CLAIM_MS: a second delivery claims the job and moves it on before this one finishes
      Object.assign(theJob(), { step: 'write', claimed_until: later, attempts: 0, updated_at: later });
      return { ok: true, value: { runId: '42' } };
    });
    await advanceJob(ORG, JOB, NOW);
    expect(theJob()).toMatchObject({ step: 'write', claimed_until: later });
  });
});

describe('advanceJob: start', () => {
  it('starts the stories run with the automation’s choices, keeps it with its request, marks the video worked on, and waits', async () => {
    expect(await advanceJob(ORG, JOB, NOW)).toBe('make');
    expect(state.start).toHaveBeenCalledWith(DOOR, expect.stringMatching(START_KEY), 'v1aaaaaaaaa', { format: 'stories', style: 'passage', quality: 'fast', count: 3 });
    const [run] = db.current.tables.workflow_runs ?? [];
    expect(run).toMatchObject({ org_id: ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '42', request: { videoId: 'v1aaaaaaaaa', format: 'stories', style: 'passage', count: 3, destinations: [PAGE, INSTAGRAM, TIKTOK] } });
    expect(theJob()).toMatchObject({ step: 'make', run_id: run?.id, attempts: 0, next_at: new Date(NOW + WAIT_RUN_MS).toISOString(), claimed_until: null });
    expect(db.current.tables.channel_videos?.[0]).toMatchObject({ run_id: run?.id });
    expectEveryQueryScoped();
  });

  it('leaves a video a person started by hand meanwhile, starting nothing', async () => {
    (db.current.tables.channel_videos?.[0] as Row).run_id = 'by-hand';
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(theJob()).toMatchObject({ step: 'done', last_error: 'auto.why.byHand' });
    expect(state.start).not.toHaveBeenCalled();
  });

  it('stops at once when the automation was turned off, the video is not one it takes, or its settings cannot be read', async () => {
    const cases: Array<[() => void, string]> = [
      [() => ((db.current.tables.automations?.[0] as Row).enabled = false), 'auto.why.off'],
      [() => ((db.current.tables.channel_videos?.[0] as Row).eligibility = 'short'), 'auto.why.notEligible'],
      [() => ((db.current.tables.automations?.[0] as Row).settings = { v: 1 }), 'auto.why.settings'],
    ];
    for (const [change, key] of cases) {
      db.current.tables.automation_jobs = [job()];
      db.current.tables.automations = [{ ...(db.current.tables.automations?.[0] as Row), enabled: true, settings: settings() }];
      (db.current.tables.channel_videos?.[0] as Row).eligibility = 'eligible';
      change();
      expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
      expect(theJob()).toMatchObject({ step: 'failed', last_error: key });
    }
    expect(state.start).not.toHaveBeenCalled();
    // what the owner turned off and what the video is are answers; settings nobody can read are a fault of ours
    expect(state.told.mock.calls).toEqual([
      ['automation.job', `[automation] job ${JOB} stopped at start: auto.why.settings`, 'error', { step: 'start', why: 'auto.why.settings' }],
    ]);
  });

  it('stops with its reason while a YouTube video is made from its owner’s file, which no one is there to send (PRD-59)', async () => {
    state.takes = 'owner-file';
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ step: 'failed', last_error: 'auto.why.ownerFile' });
    expect(state.start).not.toHaveBeenCalled();
    expect(state.told).not.toHaveBeenCalled();
    expect(db.current.tables.workflow_runs ?? []).toEqual([]);
  });

  it('tries a passing failure again after 10 minutes, then an hour on, and stops it the third time', async () => {
    state.start.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'down' } });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('start');
    expect(theJob()).toMatchObject({ step: 'start', attempts: 1, next_at: new Date(NOW + RETRY_AFTER_MS[0]).toISOString(), last_error: 'auto.why.engine' });
    const second = NOW + RETRY_AFTER_MS[0];
    expect(await advanceJob(ORG, JOB, second)).toBe('start');
    expect(theJob()).toMatchObject({ attempts: 2, next_at: new Date(second + RETRY_AFTER_MS[1]).toISOString() });
    // a failure that may pass is told only once it has stopped the job
    expect(state.told).not.toHaveBeenCalled();
    expect(await advanceJob(ORG, JOB, second + RETRY_AFTER_MS[1])).toBe('failed');
    expect(theJob()).toMatchObject({ step: 'failed', attempts: 3, last_error: 'auto.why.engine' });
    expect(state.told.mock.calls).toEqual([
      ['automation.job', `[automation] job ${JOB} stopped at start: auto.why.engine`, 'warning', { step: 'start', why: 'auto.why.engine' }],
    ]);
    expect(db.current.tables.workflow_runs).toEqual([]);
  });

  it('asks again under the same key, so a start whose answer was lost is the run it began (ADR-202)', async () => {
    state.start.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'timed out' } });
    await advanceJob(ORG, JOB, NOW);
    expect(await advanceJob(ORG, JOB, NOW + RETRY_AFTER_MS[0])).toBe('make');
    // the same video asked for otherwise, and by another job, is another start
    const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    for (const again of [{ id: JOB, settings: settings({ count: 2 }) }, { id: other, settings: settings() }]) {
      db.current.tables.automation_jobs = [job({ id: again.id })];
      db.current.tables.automations = [{ ...(db.current.tables.automations?.[0] as Row), settings: again.settings }];
      (db.current.tables.channel_videos?.[0] as Row).run_id = null;
      await advanceJob(ORG, again.id, NOW);
    }
    const [first, second, changed, others] = state.start.mock.calls.map((call) => call[1] as string);
    expect(second).toBe(first);
    expect(new Set([first, changed, others]).size).toBe(3);
  });

  it('stops at once on a refusal that will not change: a key the engine no longer takes', async () => {
    state.start.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ step: 'failed', attempts: 1 });
  });

  it('stops with the door’s own word when the engine cannot be opened', async () => {
    state.door.mockResolvedValue({ ok: false, key: 'clips.err.reconnect' });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'clips.err.reconnect' });
  });
});

describe('advanceJob: make, write and burn', () => {
  const RUN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const BURN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  beforeEach(() => {
    db.current.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '42', status: 'running', finished_at: null }];
  });

  it('never takes a run back to running over an end that was kept while the engine was asked', async () => {
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    const ended = { status: 'succeeded', finished_at: '2026-11-28T11:59:00.000Z' };
    state.view.mockImplementation(async () => {
      Object.assign(db.current.tables.workflow_runs?.[0] ?? {}, ended);
      return view({ status: 'running', finishedAt: null, clips: [] });
    });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('make');
    expect(db.current.tables.workflow_runs?.[0]).toMatchObject(ended);
    expect(state.live).not.toHaveBeenCalled();
    expectEveryQueryScoped();
  });

  it('waits while the run works, keeping its status on its row', async () => {
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    state.view.mockResolvedValue(view({ status: 'queued', clips: [] }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('make');
    expect(theJob()).toMatchObject({ step: 'make', next_at: new Date(NOW + WAIT_RUN_MS).toISOString() });
    expect(db.current.tables.workflow_runs?.[0]).toMatchObject({ status: 'queued' });
  });

  it('goes on to write the lines once the stories are made, or straight to the timeline with the hooks off', async () => {
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('write');
    expect(db.current.tables.workflow_runs?.[0]).toMatchObject({ status: 'succeeded', finished_at: '2026-11-28T11:58:00.000Z' });
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    (db.current.tables.automations?.[0] as Row).settings = settings({ hooks: false });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
  });

  it('stops when a person cancelled the run: it is not tried again, and nobody is told of a failure', async () => {
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    state.view.mockResolvedValue(view({ status: 'cancelled', clips: [] }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ step: 'failed', attempts: 0, last_error: 'auto.why.runCancelled' });
    expect(db.current.tables.workflow_runs?.[0]).toMatchObject({ status: 'cancelled' });
    expect(state.told).not.toHaveBeenCalled();
  });

  it('stops when the run failed, or when a server older than stories made clips of it', async () => {
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    state.view.mockResolvedValue(view({ status: 'failed', error: 'render: ffmpeg-stopped', clips: [] }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.runFailed' });
    // told once, as the run's own failure
    expect(state.told.mock.calls).toEqual([['run.failed', `[runs] run ${RUN} failed on its server: render: ffmpeg-stopped`, 'warning', { why: 'ffmpeg-stopped' }]]);
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    state.view.mockResolvedValue(view({ format: undefined }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'clips.why.bad-format' });
  });

  it('tries again when the run could not be read: a passing failure of the database is not a run that is gone (BUG-69)', async () => {
    db.current.tables.automation_jobs = [job({ step: 'make', run_id: RUN })];
    db.current.failures['workflow_runs:select'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await advanceJob(ORG, JOB, NOW)).toBe('make');
    expect(theJob()).toMatchObject({ step: 'make', attempts: 1, last_error: 'auto.why.unexpected' });
  });

  it('writes each story’s line, burns them, and keeps the burn with how many were written and no word of a line', async () => {
    db.current.tables.automation_jobs = [job({ step: 'write', run_id: RUN })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('burn');
    expect(state.lines).toHaveBeenCalledWith(ORG, DOOR, '42', expect.any(Array), 'passage');
    expect(state.burn).toHaveBeenCalledWith(DOOR, expect.stringMatching(START_KEY), '42', [
      { n: 1, hook: 'سطر', destination: 'التكملة' },
      { n: 2, hook: '', destination: 'التكملة' },
    ]);
    const burn = db.current.tables.workflow_runs?.find((row) => row.engine_run_id === '43');
    expect(burn?.request).toEqual({ v: 1, hooksOf: RUN, written: 1, plain: 1 });
    expect(JSON.stringify(db.current.tables)).not.toContain('سطر');
    expect(theJob()).toMatchObject({ step: 'burn', burn_run_id: burn?.id, next_at: new Date(NOW + WAIT_BURN_MS).toISOString() });
  });

  it('asks for the burn again under the same key, whatever the writer wrote the second time, and never under its run’s (ADR-202)', async () => {
    db.current.tables.automation_jobs = [job()];
    await advanceJob(ORG, JOB, NOW);
    Object.assign(theJob(), { step: 'write', next_at: new Date(NOW).toISOString() });
    state.burn.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'timed out' } });
    await advanceJob(ORG, JOB, NOW);
    state.lines.mockResolvedValue({ written: 0, lines: [{ n: 1, hook: '', destination: 'التكملة' }] });
    expect(await advanceJob(ORG, JOB, NOW + RETRY_AFTER_MS[0])).toBe('burn');
    const [first, second] = state.burn.mock.calls.map((call) => call[1] as string);
    expect(first).toMatch(START_KEY);
    expect(second).toBe(first);
    expect(first).not.toBe(state.start.mock.calls[0]?.[1]);
    // another run's burn is its own
    db.current.tables.workflow_runs = [{ id: BURN, org_id: ORG, connection_id: CONN, engine_run_id: '44', status: 'succeeded' }];
    db.current.tables.automation_jobs = [job({ step: 'write', run_id: BURN })];
    await advanceJob(ORG, JOB, NOW);
    expect(state.burn).toHaveBeenCalledTimes(3);
    expect(state.burn.mock.calls[2]?.[1]).not.toBe(first);
  });

  /** A clip whose render already drew its hook line (ADR-166). */
  const drawn = (n: number) => ({ n, seconds: 30, bytes: 1000, checks: [], preview: true, hooked: true });

  it('burns nothing when every story’s line is already drawn, and goes on to the timeline', async () => {
    db.current.tables.automation_jobs = [job({ step: 'write', run_id: RUN, attempts: 1, last_error: 'auto.why.engine' })];
    state.view.mockResolvedValue(view({ clips: [drawn(1), drawn(2)] }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(theJob()).toMatchObject({ step: 'schedule', attempts: 0, next_at: new Date(NOW).toISOString(), last_error: null });
    expect(state.lines).not.toHaveBeenCalled();
    expect(state.burn).not.toHaveBeenCalled();
  });

  it('burns nothing when every clip’s line is already drawn, and goes on to write the clips’ words', async () => {
    const clips = { v: 1, count: 2, quality: 'fast', hooks: true, destinations: [PAGE], youtubePrivacy: 'public', pinterestBoards: {}, locale: 'ar', publish: { mode: 'drafts' } };
    Object.assign(db.current.tables.automations?.[0] as Row, { format: 'clips', settings: clips });
    db.current.tables.automation_jobs = [job({ step: 'write', run_id: RUN })];
    state.view.mockResolvedValue(view({ format: 'clips', clips: [drawn(1), drawn(2)] }));
    state.writeClips.mockResolvedValue({ step: 'done', attempts: 0, next_at: new Date(NOW).toISOString(), last_error: null });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(state.writeClips).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({ hooks: true }) }), expect.anything(), NOW);
    expect(state.lines).not.toHaveBeenCalled();
    expect(state.burn).not.toHaveBeenCalled();
  });

  it('waits for the burn, then sets the stories on the timeline; a burn that failed or was cancelled sends them without their lines', async () => {
    db.current.tables.workflow_runs?.push({ id: BURN, org_id: ORG, connection_id: CONN, engine_run_id: '43', status: 'running' });
    db.current.tables.automation_jobs = [job({ step: 'burn', run_id: RUN, burn_run_id: BURN })];
    state.view.mockResolvedValue(view({ status: 'running', clips: [] }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('burn');
    state.view.mockResolvedValue(view({ status: 'failed', clips: [] }));
    expect(await advanceJob(ORG, JOB, NOW + WAIT_BURN_MS)).toBe('schedule');
    expect(theJob()).toMatchObject({ step: 'schedule', last_error: 'auto.why.burnFailed' });
    db.current.tables.automation_jobs = [job({ step: 'burn', run_id: RUN, burn_run_id: BURN })];
    state.view.mockResolvedValue(view({ status: 'cancelled', clips: [] }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(theJob()).toMatchObject({ step: 'schedule', last_error: 'auto.why.burnFailed' });
  });
});

describe('advanceJob: on a server the company runs (ADR-199)', () => {
  const RUN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const HOUR = 60 * MINUTE;
  const unreachable = { ok: false, error: { kind: 'unreachable', detail: 'timed out' } };
  const refused = { ok: false, error: { kind: 'unauthorized' } };
  const toWrite = () => {
    db.current.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '42', status: 'succeeded' }];
    db.current.tables.automation_jobs = [job({ step: 'write', run_id: RUN })];
  };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    runOnOurServer(db.current, ORG, CONN);
  });

  it('starts a run, and burns its lines, each under the server’s lease and settled once its row is kept', async () => {
    const underLease = (runId: string) => async () => {
      expect(leasesTaken(db.current).at(-1)).toEqual({ kind: 'run', outcome: null });
      return { ok: true, value: { runId } };
    };
    state.start.mockImplementation(underLease('42'));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('make');
    toWrite();
    state.burn.mockImplementation(underLease('43'));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('burn');

    expect(leasesTaken(db.current)).toEqual([
      { kind: 'run', outcome: 'settled' },
      { kind: 'run', outcome: 'settled' },
    ]);
    expectEveryQueryScoped();
  });

  it('waits an hour while the server is handed over, counting no try, however often it is asked', async () => {
    runOnOurServer(db.current, ORG, CONN, 'held');
    for (let hour = 0; hour < 4; hour += 1) {
      expect(await advanceJob(ORG, JOB, NOW + hour * HOUR)).toBe('start');
      expect(theJob()).toMatchObject({ step: 'start', attempts: 0, next_at: new Date(NOW + (hour + 1) * HOUR).toISOString(), last_error: 'err.handover', claimed_until: null });
    }
    toWrite();
    expect(await advanceJob(ORG, JOB, NOW)).toBe('write');
    expect(theJob()).toMatchObject({ attempts: 0, next_at: new Date(NOW + HOUR).toISOString(), last_error: 'err.handover' });

    expect(state.start).not.toHaveBeenCalled();
    // nor is the writer paid each hour for lines that would be thrown away (ADR-200)
    expect(state.lines).not.toHaveBeenCalled();
    expect(state.burn).not.toHaveBeenCalled();
    expect(leasesTaken(db.current).every((lease) => lease.outcome === null)).toBe(true);
  });

  it('starts once a handover is called off, with nothing left of the wait', async () => {
    runOnOurServer(db.current, ORG, CONN, 'held');
    await advanceJob(ORG, JOB, NOW);
    runOnOurServer(db.current, ORG, CONN);
    expect(await advanceJob(ORG, JOB, NOW + HOUR)).toBe('make');
    expect(theJob()).toMatchObject({ attempts: 0, last_error: null });
  });

  it('tries again by the policy when the journal cannot be asked, and stops the third time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.current.functions.ops_start_open = () => ({ data: null, error: { code: '57014', message: 'timed out' } });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('start');
    expect(theJob()).toMatchObject({ attempts: 1, next_at: new Date(NOW + RETRY_AFTER_MS[0]).toISOString(), last_error: 'auto.why.unexpected' });
    db.current.tables.automation_jobs = [job({ attempts: 2 })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(state.start).not.toHaveBeenCalled();
  });

  it('settles the lease of a start or a burn the engine refused, and keeps as unknown one it never answered', async () => {
    state.start.mockResolvedValue(refused);
    await advanceJob(ORG, JOB, NOW);
    db.current.tables.automation_jobs = [job()];
    state.start.mockResolvedValue(unreachable);
    await advanceJob(ORG, JOB, NOW);
    toWrite();
    state.burn.mockResolvedValue(refused);
    await advanceJob(ORG, JOB, NOW);
    toWrite();
    state.burn.mockResolvedValue(unreachable);
    await advanceJob(ORG, JOB, NOW);
    expect(leasesTaken(db.current).map((lease) => lease.outcome)).toEqual(['settled', 'unknown', 'settled', 'unknown']);
  });

  it('keeps the lease as unknown when a run or a burn started and its row could not be kept', async () => {
    db.current.failures['workflow_runs:insert'] = { code: '57014', message: 'timed out' };
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    toWrite();
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.keep' });
    expect(leasesTaken(db.current).map((lease) => lease.outcome)).toEqual(['unknown', 'unknown']);
  });
});

describe('advanceJob: schedule', () => {
  const RUN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  beforeEach(() => {
    db.current.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '42', status: 'succeeded' }];
    db.current.tables.automation_jobs = [job({ step: 'schedule', run_id: RUN })];
  });

  it('sets each story that fits to each story account at its time on the timeline, in order, and moves the timeline', async () => {
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    // story 3 is 75 seconds, longer than a story takes; TikTok takes no stories
    const sent = state.publish.mock.calls.map(([who, account, clip, delivery]) => [who.userId, account.id, clip.n, delivery.when.at, delivery.stories.instagram.aiLabel]);
    expect(sent).toEqual([
      [OWNER, PAGE, 1, '2026-11-29T09:00:00.000Z', true],
      [OWNER, PAGE, 2, '2026-11-29T10:00:00.000Z', true],
      [OWNER, INSTAGRAM, 1, '2026-11-29T09:00:00.000Z', true],
      [OWNER, INSTAGRAM, 2, '2026-11-29T10:00:00.000Z', true],
    ]);
    // nobody chose these publications: each delivery says it goes alone (ADR-156)
    expect(state.publish.mock.calls.every(([, , , delivery]) => delivery.alone === true)).toBe(true);
    expect(db.current.tables.automations?.[0]).toMatchObject({ last_slot_at: '2026-11-29T10:00:00.000Z' });
    expect(theJob()).toMatchObject({ step: 'done', last_error: null });
  });

  it('sets the stories its burn of hook lines made, never the run’s first files, once that burn succeeded (BUG-48)', async () => {
    state.files.mockResolvedValue('43');
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(state.files).toHaveBeenCalledWith(ORG, RUN, CONN, '42');
    expect(state.view.mock.calls.map((call) => call[1])).toEqual(['43']);
    const clips = state.publish.mock.calls.map(([, , clip]) => clip.engineRunId);
    expect(clips.length).toBeGreaterThan(0);
    expect(clips.every((engineRunId) => engineRunId === '43')).toBe(true);
  });

  it('puts the next video a gap after the latest time the automation set before', async () => {
    (db.current.tables.automations?.[0] as Row).last_slot_at = '2026-11-30T15:00:00.000Z';
    await advanceJob(ORG, JOB, NOW);
    expect(state.publish.mock.calls.map(([, , , delivery]) => delivery.when.at).slice(0, 2)).toEqual(['2026-11-30T16:00:00.000Z', '2026-11-30T17:00:00.000Z']);
  });

  it('sets nothing for drafts: everything is made and the customer schedules each', async () => {
    (db.current.tables.automations?.[0] as Row).settings = settings({ publish: { mode: 'drafts' } });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(state.publish).not.toHaveBeenCalled();
  });

  it('tries again in a minute, setting nothing, when another job moved the timeline since it was read', async () => {
    db.current.beforeWrite = (query) => {
      if (query.table === 'automations' && query.op === 'update') {
        (db.current.tables.automations?.[0] as Row).updated_at = '2026-11-28T11:59:00.000Z';
        db.current.beforeWrite = undefined;
      }
    };
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(theJob()).toMatchObject({ next_at: new Date(NOW + MINUTE).toISOString() });
    expect(state.publish).not.toHaveBeenCalled();
  });

  it('waits, setting nothing, while the timeline reaches past what a platform takes', async () => {
    (db.current.tables.automations?.[0] as Row).last_slot_at = '2027-01-30T15:00:00.000Z';
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(state.publish).not.toHaveBeenCalled();
    expect(Date.parse(String(theJob().next_at))).toBeGreaterThan(NOW);
  });

  it('never sets a story sooner than the server takes a time', async () => {
    (db.current.tables.automations?.[0] as Row).settings = settings({ publish: { mode: 'timeline', firstAt: '2026-11-01T09:00:00.000Z', gapMinutes: 60 } });
    await advanceJob(ORG, JOB, NOW);
    expect(state.publish.mock.calls[0]?.[3].when.at).toBe(new Date(NOW + SLOT_LEAD_MS).toISOString());
  });

  it('finishes the video and says so when some stories could not be set', async () => {
    state.publish.mockImplementation(async (_who: unknown, account: { id: string }) => ({ accountId: account.id, status: account.id === PAGE ? 'failed' : 'scheduled', key: null }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(theJob()).toMatchObject({ step: 'done', last_error: 'auto.why.somePublishFailed' });
  });

  describe('on a server the company runs (ADR-199)', () => {
    const HOUR = 60 * MINUTE;
    const timelineEnd = () => (db.current.tables.automations?.[0] as Row).last_slot_at;

    it('sets every story to every account under one lease of the server', async () => {
      runOnOurServer(db.current, ORG, CONN);
      expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
      expect(state.publish).toHaveBeenCalledTimes(4);
      expect(leasesTaken(db.current)).toEqual([{ kind: 'publication', outcome: 'settled' }]);
    });

    it('sets nothing while the server is being handed over: it waits an hour at a time, counts no try, and leaves the timeline where it was', async () => {
      runOnOurServer(db.current, ORG, CONN, 'held');
      for (const hour of [0, 1, 2, 3]) {
        expect(await advanceJob(ORG, JOB, NOW + hour * HOUR), `hour ${hour}`).toBe('schedule');
        expect(theJob()).toMatchObject({ attempts: 0, next_at: new Date(NOW + (hour + 1) * HOUR).toISOString(), last_error: 'err.handover', claimed_until: null });
      }
      expect(state.publish).not.toHaveBeenCalled();
      expect(timelineEnd()).toBeNull();
    });

    it('sets them once the handover is called off, with nothing left of the wait', async () => {
      runOnOurServer(db.current, ORG, CONN, 'held');
      await advanceJob(ORG, JOB, NOW);
      runOnOurServer(db.current, ORG, CONN);
      expect(await advanceJob(ORG, JOB, NOW + HOUR)).toBe('done');
      expect(theJob()).toMatchObject({ step: 'done', last_error: null });
      expect(timelineEnd()).toBe('2026-11-29T10:00:00.000Z');
    });

    it('tries again by the policy when the journal cannot say whether it may go', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      runOnOurServer(db.current, ORG, CONN);
      db.current.functions.ops_start_open = () => ({ data: null, error: { code: '57014', message: 'timed out' } });
      expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
      expect(theJob()).toMatchObject({ attempts: 1, last_error: 'auto.why.unexpected' });
      expect(state.publish).not.toHaveBeenCalled();
      expect(timelineEnd()).toBeNull();
    });
  });

  it('says nothing of a failure that passed once the stories are set, and still says their lines were not burned', async () => {
    state.view.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'down' } });
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.engine' });
    expect(await advanceJob(ORG, JOB, NOW + RETRY_AFTER_MS[0])).toBe('done');
    expect(theJob()).toMatchObject({ step: 'done', last_error: null });

    db.current.tables.automation_jobs = [job({ step: 'schedule', run_id: RUN, last_error: 'auto.why.burnFailed' })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.burnFailed' });
  });

  it('lets the hold end by itself when the step throws, tells what was thrown, and tries it again by the policy', async () => {
    const thrown = new Error('boom');
    state.publish.mockRejectedValue(thrown);
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(theJob()).toMatchObject({ attempts: 1, last_error: 'auto.why.unexpected', claimed_until: null });
    expect(CLAIM_MS).toBeGreaterThan(WAIT_RUN_MS);
    expect(state.told.mock.calls).toEqual([
      ['automation.job', `[automation] job ${JOB} broke at schedule`, 'error', { step: 'schedule', why: 'thrown' }, { cause: thrown }],
    ]);
  });
});

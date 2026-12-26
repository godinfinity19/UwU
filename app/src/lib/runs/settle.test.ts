import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fail } from '@/lib/action-result';
import type { RunView } from '@/lib/templates/content-repost/engine';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The runs nobody watches, at their boundary: a run started on a page that was closed, or with no page at all, is
 * asked of its engine by the Worker's minute, and its end is written on its own row and told to its own organisation.
 * An engine that does not answer changes nothing.
 */

const NOW = Date.UTC(2026, 11, 26, 9, 5, 0);
const MINUTE = 60_000;
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '00000000-0000-0000-0000-000000000001';
const ENGINE = '22222222-2222-4222-8222-222222222222';
const OTHER_ENGINE = '33333333-3333-4333-8333-333333333333';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  ask: vi.fn<(door: unknown, runId: string) => Promise<unknown>>(),
  shut: new Set<string>(),
  published: [] as string[],
  told: [] as unknown[][],
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/live/publish', () => ({ publishLive: async (orgId: string, topic: string) => void state.published.push(`${orgId} ${topic}`) }));
vi.mock('@/lib/publishing/run-door', () => ({
  openConnectionDoor: async (orgId: string, connectionId: string) =>
    state.shut.has(connectionId) ? fail('clips.err.reconnect') : { baseUrl: `https://${orgId}.${connectionId}`, runKey: 'key' },
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: (door: { baseUrl: string }, runId: string) => state.ask(door, runId),
}));

const { ASKED_A_MINUTE, HEARD_LATELY_MS, LEFT_ALONE_MS, settleOpenRuns } = await import('./settle');

const run = (id: string, over: Row = {}): Row => ({
  id,
  org_id: ORG,
  connection_id: ENGINE,
  engine_run_id: `e-${id}`,
  status: 'running',
  started_at: ago(12 * MINUTE),
  finished_at: null,
  error: null,
  request: { videoId: 'dQw4w9WgXcQ' },
  progress: null,
  synced_at: ago(12 * MINUTE),
  ...over,
});

const view = (over: Partial<RunView> = {}): RunView => ({ status: 'running', finishedAt: null, error: null, progress: null, clips: [], dropped: [], ...over });
const ended = view({ status: 'succeeded', finishedAt: ago(3 * MINUTE) });
const answers = (value: RunView) => ({ ok: true as const, value });

const rowOf = (id: string): Row => (state.db.tables.workflow_runs ?? []).find((row) => row.id === id) as Row;
const asked = (): string[] => state.ask.mock.calls.map(([, runId]) => String(runId));
const writes = () => queriesBy(state.db, 'admin').filter((query) => query.op !== 'select');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [
    { id: ENGINE, org_id: ORG, status: 'connected' },
    { id: OTHER_ENGINE, org_id: OTHER_ORG, status: 'connected' },
  ];
  state.ask.mockReset().mockResolvedValue(answers(view()));
  state.shut = new Set();
  state.published = [];
  state.told = [];
  return () => vi.useRealTimers();
});

describe('settleOpenRuns', () => {
  it('writes down the end of a run nobody watches, and tells its own organisation', async () => {
    state.db.tables.workflow_runs = [run('a'), run('b', { org_id: OTHER_ORG, connection_id: OTHER_ENGINE })];
    state.ask.mockImplementation(async (_door: unknown, runId: string) => answers(runId === 'e-a' ? ended : view()));

    expect(await settleOpenRuns([ENGINE, OTHER_ENGINE], NOW)).toEqual({ ended: 1, open: 1, unheard: 0 });

    expect(rowOf('a')).toMatchObject({ status: 'succeeded', finished_at: ended.finishedAt, error: null });
    expect(rowOf('b')).toMatchObject({ status: 'running', finished_at: null });
    expect(state.published).toEqual([`${ORG} runs`]);
    // each engine is asked through the door of the organisation whose run it is, and each write names it
    expect(state.ask.mock.calls.map(([door]) => (door as { baseUrl: string }).baseUrl).sort()).toEqual([`https://${OTHER_ORG}.${OTHER_ENGINE}`, `https://${ORG}.${ENGINE}`]);
    for (const { filters } of writes()) expect(filters.some(([column, test]) => column === 'org_id' && test === 'eq')).toBe(true);
  });

  it('writes a failure with its reason, and tells of it once', async () => {
    state.db.tables.workflow_runs = [run('a')];
    state.ask.mockResolvedValue(answers(view({ status: 'failed', finishedAt: ago(MINUTE), error: 'render: no-space' })));

    expect(await settleOpenRuns([ENGINE], NOW)).toEqual({ ended: 1, open: 0, unheard: 0 });
    expect(rowOf('a')).toMatchObject({ status: 'failed', error: 'render: no-space' });
    expect(state.told).toHaveLength(1);

    await settleOpenRuns([ENGINE], NOW);
    expect(state.ask).toHaveBeenCalledTimes(1);
  });

  it('keeps that a run still at work was heard of, and wakes no page for it', async () => {
    state.db.tables.workflow_runs = [run('a')];

    expect(await settleOpenRuns([ENGINE], NOW)).toEqual({ ended: 0, open: 1, unheard: 0 });
    expect(rowOf('a')).toMatchObject({ status: 'running', finished_at: null, synced_at: ago(0) });
    expect(state.published).toEqual([]);
  });

  it('tells the pages when a run that waited begins its work', async () => {
    state.db.tables.workflow_runs = [run('a', { status: 'queued' })];

    await settleOpenRuns([ENGINE], NOW);
    expect(rowOf('a')).toMatchObject({ status: 'running' });
    expect(state.published).toEqual([`${ORG} runs`]);
  });

  it('changes nothing when the engine does not answer, or its door does not open', async () => {
    state.db.tables.workflow_runs = [run('a'), run('b', { connection_id: OTHER_ENGINE, org_id: OTHER_ORG })];
    state.shut.add(OTHER_ENGINE);
    state.ask.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } });

    expect(await settleOpenRuns([ENGINE, OTHER_ENGINE], NOW)).toEqual({ ended: 0, open: 0, unheard: 2 });
    expect(asked()).toEqual(['e-a']);
    expect(writes()).toEqual([]);
  });

  it('asks only about runs of ours that are open, on the engines it was given, and that nobody heard of just now', async () => {
    state.db.tables.workflow_runs = [
      run('due'),
      run('just-heard', { synced_at: ago(HEARD_LATELY_MS - 1) }),
      run('left-long-ago', { synced_at: ago(LEFT_ALONE_MS) }),
      run('ended', { status: 'succeeded', finished_at: ago(MINUTE) }),
      run('the-customers-own', { request: null }),
      run('on-another-engine', { connection_id: OTHER_ENGINE, org_id: OTHER_ORG }),
    ];

    await settleOpenRuns([ENGINE], NOW);
    expect(asked()).toEqual(['e-due']);
  });

  it('leaves an engine alone that the check before it found stopped', async () => {
    state.db.tables.workflow_runs = [run('a')];
    state.db.tables.engine_connections = [{ id: ENGINE, org_id: ORG, status: 'error' }];

    expect(await settleOpenRuns([ENGINE], NOW)).toEqual({ ended: 0, open: 0, unheard: 0 });
    expect(state.ask).not.toHaveBeenCalled();
  });

  it('asks about a bounded number in one minute, and reaches every run in turn, whoever does not answer', async () => {
    const ids = Array.from({ length: 2 * ASKED_A_MINUTE + 1 }, (_, i) => `r${String(i).padStart(2, '0')}`);
    state.db.tables.workflow_runs = ids.map((id) => run(id));
    state.ask.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } });

    await settleOpenRuns([ENGINE], NOW);
    expect(asked()).toHaveLength(ASKED_A_MINUTE);
    for (let minute = 1; minute < ids.length; minute += 1) await settleOpenRuns([ENGINE], NOW + minute * MINUTE);
    expect(new Set(asked())).toEqual(new Set(ids.map((id) => `e-${id}`)));
  });

  it('carries on when one run cannot be settled, and tells of it', async () => {
    state.db.tables.workflow_runs = [run('a'), run('b')];
    const broke = new Error('no key');
    state.ask.mockImplementation(async (_door: unknown, runId: string) => {
      if (runId === 'e-a') throw broke;
      return answers(ended);
    });

    expect(await settleOpenRuns([ENGINE], NOW)).toEqual({ ended: 1, open: 0, unheard: 1 });
    expect(state.told).toEqual([['minute.failed', expect.stringContaining('run a'), 'error', { lane: 'runs', op: 'settle' }, { cause: broke }]]);
  });

  it.each(['engine_connections', 'workflow_runs'])('throws when %s cannot be read', async (table) => {
    state.db.tables.workflow_runs = [run('a')];
    state.db.failures[table] = { code: '08006', message: 'gone' };
    await expect(settleOpenRuns([ENGINE], NOW)).rejects.toMatchObject({ code: '08006' });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { buildRunRequest } from '@/lib/templates/content-repost/request';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { leasesTaken, runOnOurServer } from '@/test/start-journal';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const RUN = '77777777-7777-4777-8777-777777777777';
const ANOTHER_RUN = '77777777-7777-4777-8777-7777777777e9';
const BURN = '88888888-8888-4888-8888-888888888888';
const NEXT = 'التكملة في الجاية';
const FULL = 'الحلقة كاملة بالقناة';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  engine: { askAboutRun: vi.fn(), askToBurn: vi.fn() },
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/live/publish', () => ({ publishLive: async () => undefined }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1') }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: state.engine.askAboutRun,
  askToBurn: state.engine.askToBurn,
}));

const { burnHooks } = await import('./hooks-actions');

const stories = (style: 'passage' | 'highlights' = 'passage') =>
  buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, destinations: [], quality: 'max', count: 3, format: 'stories', style });

const run = (overrides: Row = {}): Row => ({
  id: RUN,
  org_id: ORG,
  connection_id: CONN,
  install_id: INSTALL,
  engine_run_id: '42',
  engine_workflow_id: 'uwuContentRepost',
  status: 'succeeded',
  started_at: '2026-11-28T09:00:00+00:00',
  progress: null,
  request: stories(),
  ...overrides,
});

const clip = (n: number): Row => ({ n, seconds: 30, bytes: 1000, checks: [], preview: true });
const madeStories = { ok: true, value: { status: 'succeeded', finishedAt: null, error: null, progress: null, clips: [clip(1), clip(2), clip(3)], dropped: [], format: 'stories' } };
const writes = () => queriesBy(state.db, 'admin').filter((query) => query.op !== 'select');

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [
    { id: CONN, org_id: ORG, engine: 'n8n', base_url: 'https://n8n.shop.example.com', api_key_ciphertext: 'sealed(key)', webhook_secret_ciphertext: 'sealed(secret)', status: 'connected' },
  ];
  state.db.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active' }];
  state.db.tables.workflow_runs = [run()];
  state.db.unique = { workflow_runs: ['connection_id', 'engine_run_id'] };
  state.role = 'owner';
  for (const fn of Object.values(state.engine)) fn.mockReset();
  state.engine.askAboutRun.mockResolvedValue(madeStories);
  state.engine.askToBurn.mockResolvedValue({ ok: true, value: { runId: '90' } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('burnHooks', () => {
  it('burns a line into every story the run made, as the room would burn it, with our own words for where it goes', async () => {
    const result = await burnHooks(RUN, [
      { n: 1, hook: ' «ساب شغله 😢 ليه» ', language: 'ar' },
      { n: 3, hook: 'this is bullshit', language: 'ar' },
    ]);
    expect(result.ok).toBe(true);
    // each line carries its clip's length as the run reported it, which sizes the burn's plan (media 0.7.0)
    expect(state.engine.askToBurn).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/^start-/), '42', [
      { n: 1, hook: 'ساب شغله ليه', destination: NEXT, seconds: 30 },
      // a story handed no line, and one whose line the room would never burn, take the plain line
      { n: 2, hook: '', destination: NEXT, seconds: 30 },
      { n: 3, hook: '', destination: FULL, seconds: 30 },
    ]);
  });

  it('burns a clips run’s every clip too, each sent to the full video it was cut from (ADR-152)', async () => {
    state.db.tables.workflow_runs = [run({ request: buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, destinations: [], quality: 'max', count: 3 }) })];
    // a server older than stories names no format, and what it made is clips
    state.engine.askAboutRun.mockResolvedValue({ ok: true, value: { ...madeStories.value, format: undefined } });
    const result = await burnHooks(RUN, [{ n: 2, hook: 'ساب شغله ليه', language: 'ar' }]);
    expect(result.ok).toBe(true);
    expect(state.engine.askToBurn).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/^start-/), '42', [
      { n: 1, hook: '', destination: FULL, seconds: 30 },
      { n: 2, hook: 'ساب شغله ليه', destination: FULL, seconds: 30 },
      { n: 3, hook: '', destination: FULL, seconds: 30 },
    ]);
  });

  /** Eight stories, those named already carrying the line their render drew. */
  const eight = (drawn: readonly number[]) => ({
    ok: true,
    value: { ...madeStories.value, clips: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => (drawn.includes(n) ? { ...clip(n), hooked: true } : clip(n))) },
  });
  const everyLine = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ n, hook: 'ساب شغله ليه', language: 'ar' }));

  it('burns no second line over one a render drew: seven of eight drawn sends exactly one, its place among all eight', async () => {
    state.engine.askAboutRun.mockResolvedValue(eight([1, 2, 3, 4, 5, 6, 7]));
    expect((await burnHooks(RUN, everyLine)).ok).toBe(true);
    expect(state.engine.askToBurn).toHaveBeenLastCalledWith(expect.anything(), expect.stringMatching(/^start-/), '42', [{ n: 8, hook: 'ساب شغله ليه', destination: FULL, seconds: 30 }]);
    expect(writes().find((query) => query.table === 'workflow_runs')?.values).toMatchObject({ request: { written: 1, plain: 0 } });

    // the one left is the fifth of eight, not the only one: it still sends the viewer to the next part
    state.db.tables.workflow_runs = [run()];
    state.engine.askAboutRun.mockResolvedValue(eight([1, 2, 3, 4, 6, 7, 8]));
    expect((await burnHooks(RUN, [])).ok).toBe(true);
    expect(state.engine.askToBurn).toHaveBeenLastCalledWith(expect.anything(), expect.stringMatching(/^start-/), '42', [{ n: 5, hook: '', destination: NEXT, seconds: 30 }]);
  });

  it('refuses a burn when every story’s line is already drawn, asking the engine for no run and keeping nothing', async () => {
    state.engine.askAboutRun.mockResolvedValue(eight([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(await burnHooks(RUN, everyLine)).toEqual({ ok: false, key: 'hooks.err.nothingToBurn' });
    expect(state.engine.askToBurn).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it('keeps the burn beside the stories it burns, with how many lines the writer wrote and never a word of one', async () => {
    const result = await burnHooks(RUN, [{ n: 1, hook: 'ساب شغله ليه', language: 'ar' }]);
    const inserted = writes().find((query) => query.op === 'insert' && query.table === 'workflow_runs');
    expect(inserted?.values).toMatchObject({ org_id: ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '90', request: { v: 1, hooksOf: RUN, written: 1, plain: 2 } });
    expect(JSON.stringify(writes())).not.toContain('ساب');
    expect(result.ok ? result.value.hooksRunId : null).toBe((inserted?.values as Row).id);
  });

  it('sends a highlights run’s every story to the full video, in English for an English line', async () => {
    state.db.tables.workflow_runs = [run({ request: stories('highlights') })];
    await burnHooks(RUN, [{ n: 2, hook: 'She quit suddenly', language: 'en' }]);
    const sent = state.engine.askToBurn.mock.calls[0]?.[3] as Row[];
    expect(sent.map((line) => line.destination)).toEqual([FULL, 'Watch full episode', FULL]);
  });

  it('refuses a stories run its server made clips of, a run still at work or with nothing made, and one that kept no request', async () => {
    state.engine.askAboutRun.mockResolvedValueOnce({ ok: true, value: { ...madeStories.value, format: undefined } });
    expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'hooks.err.nothingToBurn' });
    state.engine.askAboutRun.mockResolvedValueOnce({ ok: true, value: { ...madeStories.value, status: 'running' } });
    expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'hooks.err.nothingToBurn' });
    state.engine.askAboutRun.mockResolvedValueOnce({ ok: true, value: { ...madeStories.value, clips: [] } });
    expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'hooks.err.nothingToBurn' });
    state.db.tables.workflow_runs = [run({ request: null })];
    expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'hooks.err.nothingToBurn' });
    expect(state.engine.askToBurn).not.toHaveBeenCalled();
  });

  it('refuses a second burn while one waits or works on the server, and lets one start once it ended', async () => {
    state.db.tables.workflow_runs?.push(run({ id: BURN, engine_run_id: '60', status: 'running', started_at: '2026-11-28T10:00:00+00:00', request: { v: 1, hooksOf: RUN, written: 3, plain: 0 } }));
    state.engine.askAboutRun.mockImplementation(async (_door: unknown, runId: string) =>
      runId === '60' ? { ok: true, value: { ...madeStories.value, status: 'running' } } : madeStories,
    );
    expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'hooks.err.alreadyBurning' });
    state.engine.askAboutRun.mockImplementation(async () => madeStories);
    expect((await burnHooks(RUN, [])).ok).toBe(true);
  });

  it('asks for the same burn when its answer was lost, whatever the lines say now, and for another once that one is known (ADR-202)', async () => {
    const keys = (): unknown[] => state.engine.askToBurn.mock.calls.map((call) => call[1]);
    state.engine.askToBurn.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'timed out' } });
    expect((await burnHooks(RUN, [{ n: 1, hook: 'ساب شغله ليه', language: 'ar' }])).ok).toBe(false);
    expect((await burnHooks(RUN, [{ n: 1, hook: 'مشي وسابها ليه', language: 'ar' }])).ok).toBe(true);
    expect(keys()[1]).toBe(keys()[0]);
    // the burn it began is kept, and has ended: asked for again, it is the burn after it
    expect((await burnHooks(RUN, [])).ok).toBe(true);
    expect(keys()[2]).not.toBe(keys()[1]);
    // and another run's burn is its own, though no burn of either is known
    state.db.tables.workflow_runs = [run({ id: ANOTHER_RUN, engine_run_id: '43' })];
    expect((await burnHooks(ANOTHER_RUN, [])).ok).toBe(true);
    expect(keys()[3]).not.toBe(keys()[0]);
  });

  it('refuses a viewer, lines it cannot read, and another organisation’s run, with nothing asked of the engine', async () => {
    state.role = 'viewer';
    expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'err.forbidden' });
    state.role = 'owner';
    expect(await burnHooks(RUN, 'all')).toEqual({ ok: false, key: 'hooks.err.lines' });
    expect(await burnHooks(RUN, [{ n: 12, hook: 'x', language: 'ar' }])).toEqual({ ok: false, key: 'hooks.err.lines' });
    state.db.tables.workflow_runs = [run({ org_id: OTHER_ORG })];
    expect((await burnHooks(RUN, [])).ok).toBe(false);
    expect(state.engine.askAboutRun).not.toHaveBeenCalled();
  });

  describe('on a server the company runs (ADR-199)', () => {
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      runOnOurServer(state.db, ORG, CONN);
    });

    it('burns under the server’s lease, settled once the burn’s row is kept', async () => {
      state.engine.askToBurn.mockImplementation(async () => {
        expect(leasesTaken(state.db)).toEqual([{ kind: 'run', outcome: null }]);
        return { ok: true, value: { runId: '90' } };
      });
      state.db.functions.ops_start_close = () => {
        expect(state.db.tables.workflow_runs).toHaveLength(2);
        return { data: 'closed', error: null };
      };
      expect((await burnHooks(RUN, [])).ok).toBe(true);
      expect(leasesTaken(state.db)).toEqual([{ kind: 'run', outcome: 'settled' }]);
    });

    it('burns nothing once the server’s handover has begun', async () => {
      runOnOurServer(state.db, ORG, CONN, 'held');
      expect(await burnHooks(RUN, [])).toEqual({ ok: false, key: 'err.handover' });
      expect(state.engine.askToBurn).not.toHaveBeenCalled();
      expect(writes()).toEqual([]);
    });

    it('keeps the lease as unknown when the engine never answered, or the burn’s row could not be kept', async () => {
      state.engine.askToBurn.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'timed out' } });
      await burnHooks(RUN, []);
      state.db.failures['workflow_runs:insert'] = { code: '57014', message: 'timed out' };
      await burnHooks(RUN, []);
      expect(leasesTaken(state.db).map((lease) => lease.outcome)).toEqual(['unknown', 'unknown']);
    });

    it('settles the lease of a burn the engine refused', async () => {
      state.engine.askToBurn.mockResolvedValueOnce({ ok: false, error: { kind: 'forbidden', detail: 'wrong' } });
      await burnHooks(RUN, []);
      expect(leasesTaken(state.db).map((lease) => lease.outcome)).toEqual(['settled']);
    });
  });

  it('scopes every query to the caller’s organisation', async () => {
    await burnHooks(RUN, [{ n: 1, hook: 'ساب شغله', language: 'ar' }]);
    for (const query of state.db.queries) {
      if (query.op === 'insert') expect((query.values as Row).org_id, query.table).toBe(ORG);
      else expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
    }
  });
});

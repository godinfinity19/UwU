import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { buildRunRequest } from '@/lib/templates/content-repost/request';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const RUN = '77777777-7777-4777-8777-777777777777';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  engine: { askAboutRun: vi.fn(), askToCancel: vi.fn() },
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
  askToCancel: state.engine.askToCancel,
}));

const { cancelRun } = await import('./clips-cancel-actions');

const run = (over: Row = {}): Row => ({
  id: RUN,
  org_id: ORG,
  connection_id: CONN,
  install_id: INSTALL,
  engine_run_id: '42',
  engine_workflow_id: 'uwuContentRepost',
  status: 'running',
  started_at: '2026-11-28T09:00:00+00:00',
  finished_at: null,
  progress: null,
  request: buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, destinations: [], quality: 'max', count: 3 }),
  ...over,
});
const view = (status: string) => ({
  ok: true,
  value: { status, finishedAt: '2026-11-28T09:05:00.000Z', error: null, progress: null, clips: [], dropped: [], format: 'clips' },
});
const writes = () => queriesBy(state.db, 'admin').filter((query) => query.op !== 'select');
const theRun = () => state.db.tables.workflow_runs?.[0];

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [
    {
      id: CONN,
      org_id: ORG,
      engine: 'n8n',
      base_url: 'https://n8n.shop.example.com',
      api_key_ciphertext: 'sealed(key)',
      webhook_secret_ciphertext: 'sealed(secret)',
      status: 'connected',
    },
  ];
  state.db.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active' }];
  state.db.tables.workflow_runs = [run()];
  state.role = 'owner';
  state.engine.askAboutRun.mockReset();
  state.engine.askToCancel.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('cancelRun', () => {
  it('asks the run’s own server, and leaves the row alone while the run is only stopping', async () => {
    state.engine.askToCancel.mockResolvedValue({ ok: true, value: 'stopping' });
    expect(await cancelRun(RUN)).toEqual({ ok: true, value: { word: 'stopping' } });
    expect(state.engine.askToCancel).toHaveBeenCalledWith(expect.anything(), '42');
    expect(writes()).toEqual([]);
    expect(theRun()).toMatchObject({ status: 'running' });
  });

  it('keeps a run cancelled, with the end its server gave it', async () => {
    state.engine.askToCancel.mockResolvedValue({ ok: true, value: 'cancelled' });
    state.engine.askAboutRun.mockResolvedValue(view('cancelled'));
    expect(await cancelRun(RUN)).toEqual({ ok: true, value: { word: 'cancelled' } });
    expect(theRun()).toMatchObject({ status: 'cancelled', finished_at: '2026-11-28T09:05:00.000Z' });
  });

  it('says a run had already ended, and keeps the end it came to', async () => {
    state.engine.askToCancel.mockResolvedValue({ ok: true, value: 'ended' });
    state.engine.askAboutRun.mockResolvedValue(view('succeeded'));
    expect(await cancelRun(RUN)).toEqual({ ok: true, value: { word: 'ended' } });
    expect(theRun()).toMatchObject({ status: 'succeeded' });
  });

  it('refuses a viewer before anything is asked', async () => {
    state.role = 'viewer';
    expect(await cancelRun(RUN)).toMatchObject({ ok: false });
    expect(state.engine.askToCancel).not.toHaveBeenCalled();
  });

  it('does not find another organization’s run', async () => {
    state.db.tables.workflow_runs = [run({ org_id: OTHER_ORG })];
    expect(await cancelRun(RUN)).toMatchObject({ ok: false, key: 'clips.err.notFound' });
    expect(state.engine.askToCancel).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown', 'clips.err.notFound'],
    ['no-door', 'clips.err.cancelNeedsUpdate'],
  ])('says why nothing was stopped when the server answers %s', async (word, key) => {
    state.engine.askToCancel.mockResolvedValue({ ok: true, value: word });
    expect(await cancelRun(RUN)).toMatchObject({ ok: false, key });
    expect(writes()).toEqual([]);
  });

  it('changes nothing when the server could not be reached', async () => {
    state.engine.askToCancel.mockResolvedValue({ ok: false, error: { kind: 'unreachable' } });
    expect(await cancelRun(RUN)).toMatchObject({ ok: false });
    expect(writes()).toEqual([]);
    expect(theRun()).toMatchObject({ status: 'running' });
  });
});

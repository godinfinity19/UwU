import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The stops of a server's return at their seam (ADR-221): what a platform administrator is shown of a rebuild that did
 * not finish or of a reinstall nobody answered for, and their word on it. What is promised: a server is shown only at a
 * step no program can finish; a reinstall only once the provider had its time to say; and the word carries the server as
 * it was shown and who looked.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));
/** What the log is told of a word that was heard. */
const logged = vi.fn();

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { stopsWaiting, tellStop } = await import('./stops');

const ORG = '11111111-1111-4111-8111-111111111111';
const ADMIN = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f11';
const SECOND = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f12';
const NOW = new Date('2026-12-24T12:00:00.000Z');
const at = (time: string): string => `2026-12-24T${time}.000Z`;

const add = (table: string, ...rows: Row[]): void => {
  state.db.tables[table] = [...(state.db.tables[table] ?? []), ...rows];
};
const stands = (server: string, stage: string, overrides: Row = {}): void =>
  add('ops_allocations', { server_id: server, org_id: ORG, stage, revision: 9, generation: 4, moved_at: at('08:00:00'), ...overrides });
const reinstall = (server: string, overrides: Row = {}): void =>
  add('ops_intents', { id: 1, server_id: server, org_id: ORG, generation: 4, kind: 'reinstall', attempt: 1, outcome: 'unknown', reserved_at: at('09:00:00'), ...overrides });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  state.db = fakeDatabase();
  state.troubles = [];
  vi.stubEnv('OPS_START_FENCE', '1');
  add('organizations', { id: ORG, name: 'Nora Shop' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the stopped servers a person is shown', () => {
  it('are the two steps of a rebuild that failed, the longest waiting first, with whose they are', async () => {
    stands(SERVER, 'needs_review_verifying');
    stands(SECOND, 'needs_review_rebuilding', { moved_at: at('07:00:00') });
    const common = { orgId: ORG, revision: 9, organization: 'Nora Shop' };
    expect(await stopsWaiting()).toEqual([
      { ...common, serverId: SECOND, step: 'rebuilding', since: at('07:00:00') },
      { ...common, serverId: SERVER, step: 'verifying', since: at('08:00:00') },
    ]);
  });

  it('and a reinstall whose answer never came, since it was sent', async () => {
    stands(SERVER, 'restore_approved');
    reinstall(SERVER);
    stands(SECOND, 'needs_review_rebuilding', { moved_at: at('09:30:00') });
    expect(await stopsWaiting()).toMatchObject([
      { serverId: SERVER, step: 'reinstall', since: at('09:00:00') },
      { serverId: SECOND, step: 'rebuilding' },
    ]);
  });

  it('but none the provider may still answer for, that is known, or that an earlier return left', async () => {
    stands(SERVER, 'restore_approved');
    reinstall(SERVER, { reserved_at: at('11:00:01') });
    reinstall(SERVER, { id: 2, outcome: 'refused' });
    reinstall(SERVER, { id: 3, generation: 3 });
    reinstall(SERVER, { id: 4, kind: 'cancel' });
    expect(await stopsWaiting()).toEqual([]);
  });

  it('nor a server at any other stage, a drain’s review included, which has a card of its own', async () => {
    for (const stage of ['managed', 'restore_approved', 'rebuilding', 'verifying', 'needs_review_draining']) stands(SERVER, stage);
    // told as taken, and its stage read before the reinstall was
    stands(SECOND, 'rebuilding');
    reinstall(SECOND);
    expect(await stopsWaiting()).toEqual([]);
  });

  it('and nothing is asked while no server is handed over at all', async () => {
    stands(SERVER, 'needs_review_rebuilding');
    vi.stubEnv('OPS_START_FENCE', '');
    expect(await stopsWaiting()).toEqual([]);
    expect(state.db.queries).toEqual([]);
  });

  it('or the read fails as one, and no part of it is shown as the whole', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stands(SERVER, 'needs_review_rebuilding');
    for (const table of ['ops_allocations', 'ops_intents', 'organizations']) {
      state.db.failures = { [table]: { code: '57014', message: 'timeout' } };
      expect(await stopsWaiting(), table).toMatchObject({ ok: false });
    }
  });
});

describe('a person’s word on a stop', () => {
  const shown = { serverId: SERVER, orgId: ORG, revision: 9, by: ADMIN };
  const sent = { p_server: SERVER, p_org: ORG, p_seen: 9, p_by: ADMIN };
  const answers = (fn: string, data: unknown): void => {
    state.db.functions[fn] = () => ({ data, error: null });
  };
  beforeEach(() => {
    logged.mockReset();
    vi.spyOn(console, 'info').mockImplementation(logged);
  });

  it('sends a failed step on, from the revision they were shown and in their name', async () => {
    answers('ops_resume', 'moved');
    expect(await tellStop({ ...shown, step: 'rebuilding' })).toBe('heard');
    expect(await tellStop({ ...shown, step: 'verifying' })).toBe('heard');
    const call = { client: 'admin', fn: 'ops_resume', args: sent, headers: { 'x-uwu-idempotent': 'yes' } };
    expect(state.db.calls).toEqual([call, call]);
    expect(logged.mock.calls[0]?.[0]).toBe(`[ops] ${ADMIN} looked at server ${SERVER} at revision 9: rebuilding goes on`);
  });

  it('says what became of a reinstall, either way', async () => {
    answers('ops_reinstall_found', 'written');
    expect(await tellStop({ ...shown, step: 'reinstall', taken: true })).toBe('heard');
    expect(await tellStop({ ...shown, step: 'reinstall', taken: false })).toBe('heard');
    expect(state.db.calls.map((call) => [call.fn, call.args])).toEqual([
      ['ops_reinstall_found', { ...sent, p_taken: true }],
      ['ops_reinstall_found', { ...sent, p_taken: false }],
    ]);
    expect(logged.mock.calls.map(([line]) => String(line).split(': ')[1])).toEqual(['the reinstall was taken', 'the reinstall was not taken']);
  });

  it('comes too late for a server that moved on since, or a reinstall known by then', async () => {
    answers('ops_resume', 'stale');
    answers('ops_reinstall_found', 'settled');
    expect(await tellStop({ ...shown, step: 'rebuilding' })).toBe('late');
    expect(await tellStop({ ...shown, step: 'reinstall', taken: true })).toBe('late');
    answers('ops_reinstall_found', 'stale');
    expect(await tellStop({ ...shown, step: 'reinstall', taken: true })).toBe('late');
    expect(state.troubles).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  });

  it('is not taken for heard when nothing was written, and is told with the server’s name', async () => {
    for (const answer of [
      { data: 'unadopted', error: null },
      // a word of the other door’s
      { data: 'written', error: null },
      { data: null, error: { code: 'PGRST202', message: 'no such function' } },
    ]) {
      state.troubles = [];
      state.db.functions.ops_resume = () => answer;
      expect(await tellStop({ ...shown, step: 'verifying' })).toBeNull();
      expect(state.troubles).toMatchObject([['ops.handover', expect.stringContaining(SERVER), 'error', { step: 'resumed' }]]);
    }
    state.troubles = [];
    answers('ops_reinstall_found', 'moved');
    expect(await tellStop({ ...shown, step: 'reinstall', taken: true })).toBeNull();
    expect(state.troubles).toMatchObject([['ops.handover', expect.stringContaining(SERVER), 'error', { step: 'reinstall_found' }]]);
  });
});

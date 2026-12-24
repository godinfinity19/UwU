import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * The servers whose agent never came in, at the seam of one minute (ADR-206): an in-memory Supabase plays
 * `ops_agents_unclaimed` of `0047`, which names each server once. What is promised: a person is told of every server it
 * names, in one line; nobody is told when it names none; an answer that cannot be read is told as such; and while no
 * agent may ask, the database is not asked either.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { tellMissingAgents } = await import('./missing-agents');

const ORG = '11111111-1111-4111-8111-111111111111';
const [FIRST, SECOND] = ['1', '2'].map((n) => `6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f1${n}`) as [string, string];

const named = (...servers: string[]): void => {
  const data = servers.map((server_id) => ({ server_id, org_id: ORG, generation: 1 }));
  state.db.functions.ops_agents_unclaimed = () => ({ data, error: null });
};

beforeEach(() => {
  state.db = fakeDatabase();
  state.troubles = [];
  vi.stubEnv('OPS_AGENT_DOOR', '1');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a server whose agent never came in', () => {
  it('is told to a person by its id, every one of the minute’s in one line', async () => {
    named(FIRST, SECOND);
    expect(await tellMissingAgents()).toEqual({ missing: 2 });
    expect(state.troubles).toEqual([['ops.agent', expect.stringContaining(`${FIRST}, ${SECOND}`), 'error', { why: 'missing' }, { everyTime: true }]]);
    // it ends the tokens it names, so our own client never sends it twice
    expect(state.db.calls).toMatchObject([{ client: 'admin', fn: 'ops_agents_unclaimed' }]);
    expect(state.db.calls[0]).not.toHaveProperty('headers');
  });

  it('is nobody’s news when every host came in', async () => {
    named();
    expect(await tellMissingAgents()).toEqual({ missing: 0 });
    expect(state.troubles).toEqual([]);
  });
});

describe('a minute that hears nothing it can use', () => {
  it('fails when the database says no, which its own door has told', async () => {
    state.db.functions.ops_agents_unclaimed = () => ({ data: null, error: { code: '42883', message: 'no such function' } });
    expect(await tellMissingAgents()).toMatchObject({ ok: false });
    expect(state.troubles).toEqual([]);
  });

  it('fails and tells a person when the answer is not a list of servers', async () => {
    const overlong = Array.from({ length: 101 }, () => ({ server_id: FIRST }));
    for (const data of [null, [{ server: FIRST }], 'none', [{ server_id: 'a line\nof its own' }], overlong]) {
      state.troubles = [];
      state.db.functions.ops_agents_unclaimed = () => ({ data, error: null });
      expect(await tellMissingAgents()).toMatchObject({ ok: false });
      expect(state.troubles).toEqual([['ops.agent', expect.any(String), 'error', { why: 'unread' }]]);
    }
  });

  it('asks nothing while no agent may ask', async () => {
    for (const off of ['', '0', 'true']) {
      vi.stubEnv('OPS_AGENT_DOOR', off);
      expect(await tellMissingAgents()).toEqual({ missing: 0 });
    }
    expect(state.db.calls).toEqual([]);
  });
});

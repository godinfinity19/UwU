import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * What only the silence of a managed server's agent tells, at the seam of one minute (ADR-206): an in-memory Supabase
 * plays the three watches of the journal, `ops_agents_unclaimed` of `0047` and `ops_agents_silent` and
 * `ops_releases_unended` of `0060`, each of which names a thing once. What is promised: a person is told of everything
 * each names, in one line a watch; nobody is told when it names none; an answer that cannot be read is told as such,
 * and stops neither of the others; and while no agent may ask, the database is not asked either.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { tellMissingAgents, SILENT_FOR_HOURS, UNENDED_FOR_HOURS } = await import('./missing-agents');

const ORG = '11111111-1111-4111-8111-111111111111';
const [FIRST, SECOND] = ['1', '2'].map((n) => `6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f1${n}`) as [string, string];
const NOBODY = { missing: 0, silent: 0, unended: 0 };

/** As PostgREST writes a moment. */
const AT = '2026-12-25T20:01:02.345678+00:00';

/** Each watch, the row it names a server in, and what the person's line says of that server. */
const WATCHES = [
  { why: 'missing', fn: 'ops_agents_unclaimed', row: { generation: 1 }, says: (server: string) => server },
  { why: 'silent', fn: 'ops_agents_silent', row: { silent_since: AT }, says: (server: string) => `${server} since ${AT}` },
  { why: 'unended', fn: 'ops_releases_unended', row: { sequence: 7, kept_at: AT }, says: (server: string) => `7 of ${server} given at ${AT}` },
] as const;

const rowsOf = (row: object, servers: readonly string[]) => servers.map((server_id) => ({ server_id, org_id: ORG, ...row }));
const answer = (fn: string, data: unknown): void => void (state.db.functions[fn] = () => ({ data, error: null }));

beforeEach(() => {
  state.db = fakeDatabase();
  for (const { fn } of WATCHES) answer(fn, []);
  state.troubles = [];
  vi.stubEnv('OPS_AGENT_DOOR', '1');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(WATCHES)('what $fn names', ({ why, fn, row, says }) => {
  it('is told to a person, every server of the minute’s in one line', async () => {
    answer(fn, rowsOf(row, [FIRST, SECOND]));
    expect(await tellMissingAgents()).toEqual({ ...NOBODY, [why]: 2 });
    expect(state.troubles).toEqual([['ops.agent', expect.stringContaining(`${says(FIRST)}, ${says(SECOND)}`), 'error', { why }, { everyTime: true }]]);
  });

  it('is told as unread when the answer is not a list of such rows, and the others are heard all the same', async () => {
    const others = WATCHES.filter((other) => other.why !== why);
    for (const other of others) answer(other.fn, rowsOf(other.row, [FIRST]));
    const unlike = [...Object.keys(row).filter((key) => key !== 'generation'), 'server_id'].map((key) => [{ ...rowsOf(row, [FIRST])[0], [key]: 'a line\nof its own' }]);
    for (const data of [null, 'none', [{ server: FIRST }], rowsOf(row, Array.from({ length: 101 }, () => FIRST)), ...unlike]) {
      state.troubles = [];
      answer(fn, data);
      expect(await tellMissingAgents()).toMatchObject({ ok: false });
      expect(state.troubles).toHaveLength(3);
      expect(state.troubles).toContainEqual(['ops.agent', expect.any(String), 'error', { why: 'unread' }]);
      for (const other of others) expect(state.troubles).toContainEqual(['ops.agent', expect.stringContaining(other.says(FIRST)), 'error', { why: other.why }, { everyTime: true }]);
    }
  });

  it('fails the minute when the database says no, which its own door has told, and the others are heard all the same', async () => {
    const others = WATCHES.filter((other) => other.why !== why);
    for (const other of others) answer(other.fn, rowsOf(other.row, [FIRST]));
    state.db.functions[fn] = () => ({ data: null, error: { code: '42883', message: 'no such function' } });
    expect(await tellMissingAgents()).toMatchObject({ ok: false });
    expect(state.troubles.map(([, , , tags]) => tags)).toEqual(others.map((other) => ({ why: other.why })));
  });
});

describe('the minute', () => {
  it('asks each watch once, of hosts silent for a quarter of a day and releases unended for one', async () => {
    expect(await tellMissingAgents()).toEqual(NOBODY);
    expect(state.troubles).toEqual([]);
    expect([SILENT_FOR_HOURS, UNENDED_FOR_HOURS]).toEqual([6, 24]);
    // each writes down what it names, so our own client never sends one twice: none carries the header that lets it
    expect(state.db.calls).toEqual([
      { client: 'admin', fn: 'ops_agents_unclaimed', args: undefined },
      { client: 'admin', fn: 'ops_agents_silent', args: { p_hours: 6 } },
      { client: 'admin', fn: 'ops_releases_unended', args: { p_hours: 24 } },
    ]);
  });

  it('asks nothing while no agent may ask', async () => {
    for (const off of ['', '0', 'true']) {
      vi.stubEnv('OPS_AGENT_DOOR', off);
      expect(await tellMissingAgents()).toEqual(NOBODY);
    }
    expect(state.db.calls).toEqual([]);
  });
});

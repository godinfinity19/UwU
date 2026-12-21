import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { fakeClient, fakeDatabase, type DbError, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The freeze at its seam (ADR-199): one minute's look at the servers whose handover was asked for. An in-memory
 * Supabase plays the journal. What is promised: only a server at `handover_requested` is spoken for, at the revision
 * it was read at and in its own organization; a server with a start on its way is asked about again and holds up no
 * other; and with the fence off, when no door has stopped, nothing is said and nothing is asked.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { freezeIntakes } = await import('./freeze');

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const [FIRST, SECOND, THIRD] = ['1', '2', '3'].map((n) => `6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f1${n}`) as [string, string, string];

const allocation = (server: string, overrides: Row = {}): Row => ({
  server_id: server,
  org_id: ORG,
  stage: 'handover_requested',
  revision: 1,
  generation: 1,
  ...overrides,
});
const reports = () => state.db.calls.filter((call) => call.fn === 'ops_report');
/** What the journal answers for each server; `written` for one not named. */
const journal = (said: Readonly<Record<string, { data: unknown; error: DbError | null }>> = {}): void => {
  state.db.functions.ops_report = (args) => said[(args as { p_server: string }).p_server] ?? { data: 'written', error: null };
};

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.ops_allocations = [allocation(FIRST)];
  state.troubles = [];
  journal();
  vi.stubEnv('OPS_START_FENCE', '1');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a server whose handover was asked for', () => {
  it('is reported frozen in its own organization, from the revision it was read at', async () => {
    state.db.tables.ops_allocations = [allocation(FIRST, { revision: 7 }), allocation(SECOND, { org_id: OTHER_ORG, revision: 1 })];

    expect(await freezeIntakes()).toEqual({ frozen: 2, starting: 0 });

    const frozen = { p_fact: 'intake_frozen', p_unknown: null, p_export: null };
    expect(reports().map((call) => call.args)).toEqual([
      { p_server: FIRST, p_org: ORG, p_seen: 7, ...frozen },
      { p_server: SECOND, p_org: OTHER_ORG, p_seen: 1, ...frozen },
    ]);
  });

  it('is the only one spoken for: a server at any other stage is left alone', async () => {
    state.db.tables.ops_allocations = [
      allocation(FIRST, { stage: 'managed' }),
      allocation(SECOND, { stage: 'draining' }),
      allocation(THIRD, { stage: 'self_managed' }),
    ];

    expect(await freezeIntakes()).toEqual({ frozen: 0, starting: 0 });
    expect(reports()).toEqual([]);
  });

  it('waits while a start is on its way, and holds up no other server', async () => {
    state.db.tables.ops_allocations = [allocation(FIRST), allocation(SECOND)];
    journal({ [FIRST]: { data: 'starting', error: null } });

    expect(await freezeIntakes()).toEqual({ frozen: 1, starting: 1 });
    expect(state.troubles).toEqual([]);
  });

  it('that moved since it was read is read again the next minute, with nothing to tell', async () => {
    journal({ [FIRST]: { data: 'stale', error: null } });

    expect(await freezeIntakes()).toEqual({ frozen: 0, starting: 0 });
    expect(state.troubles).toEqual([]);
  });
});

describe('a report the journal did not take', () => {
  it.each([
    ['an error', { data: null, error: { code: '08006', message: 'connection reset' } }, 'connection reset'],
    ['a word nobody knows', { data: 'perhaps', error: null }, 'not one it knows'],
    ['a server the journal does not hold', { data: 'unadopted', error: null }, 'unadopted'],
  ])('is told with its server after %s, and the next server is still reported', async (_what, answer, said) => {
    state.db.tables.ops_allocations = [allocation(FIRST), allocation(SECOND)];
    journal({ [FIRST]: answer });

    expect(await freezeIntakes()).toEqual({ frozen: 1, starting: 0 });

    expect(state.troubles).toHaveLength(1);
    expect(state.troubles[0]?.[0]).toBe('ops.handover');
    expect(state.troubles[0]?.[1]).toContain(FIRST);
    expect(state.troubles[0]?.[1]).toContain(said);
  });

  it('is one the network may ask again: the same fact at the same revision is one report', async () => {
    await freezeIntakes();
    expect(reports()[0]?.headers).toMatchObject({ [IDEMPOTENT.header]: IDEMPOTENT.value });
  });
});

describe('a minute that cannot speak', () => {
  it.each(['', '0', 'true'])('says and asks nothing with the fence off (%j)', async (value) => {
    vi.stubEnv('OPS_START_FENCE', value);

    expect(await freezeIntakes()).toEqual({ frozen: 0, starting: 0 });

    expect(state.db.calls).toEqual([]);
    expect(state.db.queries).toEqual([]);
  });

  it('fails when the servers cannot be read, so the minute’s failure is logged', async () => {
    state.db.failures['ops_allocations:select'] = { code: '42501', message: 'permission denied' };

    expect(await freezeIntakes()).toMatchObject({ ok: false, key: 'err.unexpected' });
    expect(reports()).toEqual([]);
  });

  it('speaks for a hundred servers at most, in their own order', async () => {
    const id = (n: number) => `6f1d3c2a-8b4e-4c1f-9a7d-${String(n).padStart(12, '0')}`;
    state.db.tables.ops_allocations = Array.from({ length: 120 }, (_, n) => allocation(id(119 - n)));

    expect(await freezeIntakes()).toEqual({ frozen: 100, starting: 0 });
    const asked = reports().map((call) => (call.args as { p_server: string }).p_server);
    expect(asked.at(0)).toBe(id(0));
    expect(asked.at(-1)).toBe(id(99));
  });
});

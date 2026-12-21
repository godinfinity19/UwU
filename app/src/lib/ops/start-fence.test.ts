import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fail } from '@/lib/action-result';
import type { EngineError } from '@/lib/engines/port';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The start fence at its seam (ADR-199): a door says where it starts work and how, and the fence takes the server's
 * lease around it. An in-memory Supabase plays the journal's two doors and the servers' records. What is promised: with
 * the switch off nothing is asked at all; a server its handover has begun starts nothing; a lease is settled only once
 * it is known what came of the start; and a journal that cannot answer never lets a start through.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { startFenced, tookNothing } = await import('./start-fence');

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONNECTION = '77777777-7777-4777-8777-777777777777';
const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ON = { orgId: ORG, connectionId: CONNECTION, kind: 'run' } as const;

const server = (overrides: Row = {}): Row => ({ id: SERVER, org_id: ORG, connection_id: CONNECTION, status: 'ready', ...overrides });
/** What the journal answers to each of its two doors. */
const journal = (open: unknown, close: unknown = 'closed'): void => {
  state.db.functions.ops_start_open = () => ({ data: open, error: null });
  state.db.functions.ops_start_close = () => ({ data: close, error: null });
};
const asked = (fn: string) => state.db.calls.filter((call) => call.fn === fn);
const ticketOf = (call: { readonly args: unknown } | undefined) => (call?.args as { p_ticket: string }).p_ticket;

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.managed_servers = [server()];
  state.troubles = [];
  journal('open');
  vi.stubEnv('OPS_START_FENCE', '1');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a start on a server the company holds', () => {
  it('opens a lease under a ticket of its own, starts, and settles it by the same ticket', async () => {
    const start = vi.fn(async () => {
      expect(asked('ops_start_open')).toHaveLength(1);
      expect(asked('ops_start_close')).toHaveLength(0);
      return { answer: 'run-42', known: true };
    });

    expect(await startFenced(ON, start)).toBe('run-42');

    expect(start).toHaveBeenCalledTimes(1);
    const [open] = asked('ops_start_open');
    const ticket = ticketOf(open);
    expect(ticket).toMatch(UUID);
    expect(open?.args).toEqual({ p_ticket: ticket, p_server: SERVER, p_org: ORG, p_kind: 'run' });
    expect(asked('ops_start_close').map((call) => call.args)).toEqual([{ p_ticket: ticket, p_org: ORG, p_outcome: 'settled' }]);
  });
});

describe('with the switch off', () => {
  it.each(['', '0', 'true'])('starts and asks the database nothing (%j)', async (value) => {
    vi.stubEnv('OPS_START_FENCE', value);

    expect(await startFenced(ON, async () => ({ answer: 'run-42', known: false }))).toBe('run-42');

    expect(state.db.calls).toEqual([]);
    expect(state.db.queries).toEqual([]);
  });
});

describe('a start where the company holds no server', () => {
  it.each([
    ['the customer’s own engine', []],
    ['another connection’s server', [server({ connection_id: '88888888-8888-4888-8888-888888888888' })]],
    ['another organization’s record of the same connection', [server({ org_id: OTHER_ORG })]],
    ['a server already retired', [server({ status: 'retired' })]],
  ])('starts with no lease on %s', async (_what, servers) => {
    state.db.tables.managed_servers = servers;

    expect(await startFenced(ON, async () => ({ answer: 'run-42', known: true }))).toBe('run-42');

    expect(state.db.calls).toEqual([]);
  });

  it('starts with no lease to settle on a server the journal does not hold', async () => {
    journal('unadopted');

    expect(await startFenced(ON, async () => ({ answer: 'run-42', known: false }))).toBe('run-42');

    expect(asked('ops_start_open')).toHaveLength(1);
    expect(asked('ops_start_close')).toEqual([]);
  });
});

describe('a start that may not go', () => {
  it('starts nothing on a server its handover has begun, and says so', async () => {
    journal('held');
    const start = vi.fn();

    expect(await startFenced(ON, start)).toEqual(fail('err.handover'));

    expect(start).not.toHaveBeenCalled();
    expect(asked('ops_start_close')).toEqual([]);
    // an ordinary answer, not a trouble
    expect(state.troubles).toEqual([]);
  });

  it('starts nothing when the servers cannot be read, and tells it', async () => {
    state.db.failures.managed_servers = { code: '57P01', message: 'connection reset' };
    const start = vi.fn();

    expect(await startFenced(ON, start)).toEqual(fail('err.unexpected'));

    expect(start).not.toHaveBeenCalled();
    expect(state.db.calls).toEqual([]);
    expect(state.troubles).toHaveLength(1);
  });

  it('starts nothing when two servers name one connection: which lease to take is not known', async () => {
    state.db.tables.managed_servers = [server(), server({ id: '2b7e4c90-1d3a-4f6b-8c2e-5a9d7f1e3b40' })];
    const start = vi.fn();

    expect(await startFenced(ON, start)).toEqual(fail('err.unexpected'));

    expect(start).not.toHaveBeenCalled();
    expect(state.db.calls).toEqual([]);
    expect(state.troubles).toHaveLength(1);
  });

  it('starts nothing when the journal does not answer, and lets go of a lease it may have written', async () => {
    state.db.functions.ops_start_open = () => ({ data: null, error: { code: '', message: 'fetch failed' } });
    const start = vi.fn();

    expect(await startFenced(ON, start)).toEqual(fail('err.unexpected'));

    expect(start).not.toHaveBeenCalled();
    const ticket = ticketOf(asked('ops_start_open')[0]);
    expect(asked('ops_start_close').map((call) => call.args)).toEqual([{ p_ticket: ticket, p_org: ORG, p_outcome: 'settled' }]);
    expect(state.troubles).toHaveLength(1);
  });

  it('starts nothing on an answer it does not know', async () => {
    journal('opened');
    const start = vi.fn();

    expect(await startFenced(ON, start)).toEqual(fail('err.unexpected'));

    expect(start).not.toHaveBeenCalled();
    expect(state.troubles).toHaveLength(1);
  });
});

describe('what became of a start', () => {
  it('keeps the lease as unknown when no answer says whether the engine took it', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(await startFenced(ON, async () => ({ answer: 'no answer', known: false }))).toBe('no answer');

    const ticket = ticketOf(asked('ops_start_open')[0]);
    expect(asked('ops_start_close').map((call) => call.args)).toEqual([{ p_ticket: ticket, p_org: ORG, p_outcome: 'unknown' }]);
    expect(warned.mock.calls[0]?.[0]).toContain(ticket);
  });

  it('keeps it as unknown when the start throws, and throws the same error on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cut = new Error('the isolate ran out of time');

    await expect(startFenced(ON, () => Promise.reject(cut))).rejects.toBe(cut);

    expect(asked('ops_start_close').map((call) => (call.args as { p_outcome: string }).p_outcome)).toEqual(['unknown']);
  });

  it('answers what the door answered when the lease could not be closed, and tells it', async () => {
    state.db.functions.ops_start_close = () => ({ data: null, error: { code: '', message: 'fetch failed' } });

    expect(await startFenced(ON, async () => ({ answer: 'run-42', known: true }))).toBe('run-42');

    expect(state.troubles).toEqual([['ops.start', expect.stringContaining('could not be closed as settled'), 'error', { step: 'close', kind: 'run' }]]);
  });

  it('gives two starts at once a lease each', async () => {
    const answers = await Promise.all([
      startFenced(ON, async () => ({ answer: 'run-42', known: true })),
      startFenced(ON, async () => ({ answer: 'run-43', known: true })),
    ]);

    expect(answers).toEqual(['run-42', 'run-43']);
    const opened = asked('ops_start_open').map(ticketOf);
    expect(new Set(opened).size).toBe(2);
    expect(asked('ops_start_close').map(ticketOf).sort()).toEqual([...opened].sort());
  });

  it('marks both of the journal’s doors as asked once however often they are sent', async () => {
    await startFenced(ON, async () => ({ answer: 'run-42', known: true }));

    expect(state.db.calls.map((call) => call.headers)).toEqual([
      { [IDEMPOTENT.header]: IDEMPOTENT.value },
      { [IDEMPOTENT.header]: IDEMPOTENT.value },
    ]);
  });
});

describe('whether the engine certainly took nothing', () => {
  it.each<[EngineError, boolean]>([
    [{ kind: 'refused', reason: 'privateAddress' }, true],
    [{ kind: 'unauthorized' }, true],
    [{ kind: 'forbidden', detail: 'no scope' }, true],
    [{ kind: 'unsupported', feature: 'runs' }, true],
    [{ kind: 'elsewhere', zones: ['eu1.make.com'] }, true],
    [{ kind: 'rejected', status: 404, detail: 'not registered' }, true],
    [{ kind: 'rejected', status: 499, detail: '' }, true],
    // the engine may have begun before it failed, or answered something nobody could read
    [{ kind: 'rejected', status: 500, detail: '' }, false],
    [{ kind: 'unreachable', detail: 'timed out' }, false],
    [{ kind: 'malformed', detail: 'no run id' }, false],
  ])('%j: %s', (error, nothing) => {
    expect(tookNothing(error)).toBe(nothing);
  });
});

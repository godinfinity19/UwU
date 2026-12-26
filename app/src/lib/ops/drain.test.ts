import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EngineResult } from '@/lib/engines/port';
import { CLIP_TICKET_TTL_SECONDS } from '@/lib/publishing/clip-ticket';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The drain at its seam (ADR-200): one minute's look at the servers whose intake is frozen. An in-memory Supabase plays
 * the journal and a stub plays the engine. What is promised: nothing is said while anything of the product is still
 * under way on a server; a start whose end the engine can tell is settled, and one it cannot is counted, never guessed;
 * and a server that never goes quiet ends with a person, not with a seal.
 */

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  troubles: [] as unknown[][],
  isIdle: null as unknown as ReturnType<typeof vi.fn>,
  refused: new Set<string>(),
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1') }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async (url: string) => (state.refused.has(url) ? { ok: false, reason: 'resolvesPrivate' } : { ok: true }),
}));
vi.mock('@/lib/engines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/engines')>()),
  engineFor: () => ({ isIdle: state.isIdle }),
}));

const { drainServers, DRAIN_LIMIT_MS } = await import('./drain');

const NOW = Date.UTC(2026, 11, 22, 0, 0, 0);
const MINUTE = 60_000;
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const [FIRST, SECOND, THIRD] = ['1', '2', '3'].map((n) => `6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f1${n}`) as [string, string, string];
const connectionOf = (server: string): string => `c${server.slice(1)}`;
const IDLE: EngineResult<boolean> = { ok: true, value: true };
const BUSY: EngineResult<boolean> = { ok: true, value: false };
const SILENT: EngineResult<boolean> = { ok: false, error: { kind: 'unreachable', detail: 'timeout' } };

/** A server being drained, with the engine it runs; an hour into it unless told. */
function draining(server: string, overrides: Row = {}): void {
  const { tables } = state.db;
  const row: Row = { server_id: server, org_id: ORG, stage: 'draining', revision: 2, generation: 2, moved_at: ago(60 * MINUTE), ...overrides };
  tables.ops_allocations = [...(tables.ops_allocations ?? []), row];
  tables.managed_servers = [...(tables.managed_servers ?? []), { id: server, org_id: row.org_id, connection_id: connectionOf(server), status: 'ready' }];
  tables.engine_connections = [
    ...(tables.engine_connections ?? []),
    { id: connectionOf(server), org_id: row.org_id, engine: 'n8n', base_url: `https://${server.slice(-1)}.example.com`, api_key_ciphertext: `sealed(key-${server.slice(-1)})` },
  ];
}

let ticket = 0;
/** A start nobody settled, its lease long over unless told. */
function start(server: string, kind: string, overrides: Row = {}): string {
  const id = `00000000-0000-4000-8000-${String(++ticket).padStart(12, '0')}`;
  const row: Row = { id, server_id: server, org_id: ORG, generation: 1, kind, opened_at: ago(75 * MINUTE), expires_at: ago(60 * MINUTE), unknown_at: ago(74 * MINUTE), ...overrides };
  state.db.tables.ops_starts = [...(state.db.tables.ops_starts ?? []), row];
  return id;
}

const reports = () => state.db.calls.filter((call) => call.fn === 'ops_report').map((call) => call.args);
const settled = () => state.db.calls.filter((call) => call.fn === 'ops_start_close').map((call) => call.args);
/** What a minute came to: servers reported, servers still at work, servers that could not be looked at. */
const came = (reported: number, working: number, failed = 0) => ({ drained: reported, working, failed });
const drained = (server: string, unknown: number, overrides: Row = {}): Row => ({
  p_server: server,
  p_org: ORG,
  p_seen: 2,
  p_fact: 'drained',
  p_unknown: unknown,
  p_export: 'missing',
  ...overrides,
});

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.functions.ops_report = () => ({ data: 'written', error: null });
  state.db.functions.ops_start_close = () => ({ data: 'closed', error: null });
  state.troubles = [];
  state.refused.clear();
  state.isIdle = vi.fn(async () => IDLE);
  vi.stubEnv('OPS_START_FENCE', '1');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a server with nothing under way', () => {
  it('is reported drained in its own organization, at the revision it was read at, with its export still missing', async () => {
    draining(FIRST, { revision: 7 });
    draining(SECOND, { org_id: OTHER_ORG });

    expect(await drainServers(NOW)).toEqual(came(2, 0));

    expect(reports()).toHaveLength(2);
    expect(reports()).toEqual(expect.arrayContaining([drained(FIRST, 0, { p_seen: 7 }), drained(SECOND, 0, { p_org: OTHER_ORG })]));
    // a run that only waits is lost with the server, so it is work here
    expect(state.isIdle).toHaveBeenCalledWith({ baseUrl: 'https://1.example.com', apiKey: 'key-1' }, { waitsAside: false });
    expect(state.troubles).toEqual([]);
  });

  it('is asked about in its own organization alone, whatever is read of it', async () => {
    draining(FIRST, { moved_at: ago(MINUTE) });
    start(FIRST, 'run');
    await drainServers(NOW);

    const ofServers = state.db.queries.filter((query) => query.table !== 'ops_allocations' && query.table !== 'ops_reports');
    expect(new Set(ofServers.map((query) => query.table))).toEqual(new Set(['ops_starts', 'managed_servers', 'engine_connections', 'publications']));
    for (const query of ofServers) expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('is the only one looked at: a server at any other stage is left alone, and its engine is not asked', async () => {
    draining(FIRST, { stage: 'managed' });
    draining(SECOND, { stage: 'handover_requested' });
    draining(THIRD, { stage: 'needs_review_draining' });

    expect(await drainServers(NOW)).toEqual(came(0, 0));
    expect(reports()).toEqual([]);
    expect(state.isIdle).not.toHaveBeenCalled();
  });

  it('is asked nothing more once its report stands at its revision', async () => {
    draining(FIRST);
    state.db.tables.ops_reports = [{ server_id: FIRST, org_id: ORG, revision: 2, fact: 'drained', unknown_effects: 0, export: 'missing' }];

    expect(await drainServers(NOW)).toEqual(came(0, 0));
    expect(state.isIdle).not.toHaveBeenCalled();
  });

  it('is drained again after a person sent it back: a report of an earlier revision is not of this one', async () => {
    draining(FIRST, { revision: 4 });
    state.db.tables.ops_reports = [{ server_id: FIRST, org_id: ORG, revision: 2, fact: 'drained', unknown_effects: 1, export: 'missing' }];

    expect(await drainServers(NOW)).toEqual(came(1, 0));
    expect(reports()).toEqual([drained(FIRST, 0, { p_seen: 4 })]);
  });
});

describe('work under way on a server', () => {
  it('is waited for: nothing is said while the engine is busy, and no other server waits with it', async () => {
    draining(FIRST);
    draining(SECOND);
    state.isIdle.mockImplementation(async ({ apiKey }: { apiKey: string }) => (apiKey === 'key-1' ? BUSY : IDLE));

    expect(await drainServers(NOW)).toEqual(came(1, 1));
    expect(reports()).toEqual([drained(SECOND, 0)]);
  });

  it.each([
    ['does not answer', () => state.isIdle.mockResolvedValue(SILENT)],
    ['answers that the key is not its own any more', () => state.isIdle.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })],
    ['has an address the key may not go to', () => state.refused.add('https://1.example.com')],
    ['is not one the product still holds', () => (state.db.tables.engine_connections = [])],
    ['was never connected', () => (state.db.tables.managed_servers = [{ id: FIRST, org_id: ORG, connection_id: null, status: 'ready' }])],
    ['belongs to another organization', () => (state.db.tables.engine_connections = [{ ...state.db.tables.engine_connections?.[0], org_id: OTHER_ORG }])],
  ])('may be there while the engine %s: silence is never taken for quiet', async (_what, arrange) => {
    draining(FIRST);
    arrange();

    expect(await drainServers(NOW)).toEqual(came(0, 1));
    expect(reports()).toEqual([]);
  });

  it('may still arrive while a start’s lease lasts, so the engine is not even asked', async () => {
    draining(FIRST);
    start(FIRST, 'run', { expires_at: ago(-MINUTE) });

    expect(await drainServers(NOW)).toEqual(came(0, 1));
    expect(reports()).toEqual([]);
    expect(settled()).toEqual([]);
    expect(state.isIdle).not.toHaveBeenCalled();
  });

  it('ends with a person after the limit: whatever the engine still does is one more effect nobody knows', async () => {
    draining(FIRST, { moved_at: ago(DRAIN_LIMIT_MS) });
    draining(SECOND, { moved_at: ago(DRAIN_LIMIT_MS - 1) });
    state.isIdle.mockResolvedValue(BUSY);

    expect(await drainServers(NOW)).toEqual(came(1, 1));

    expect(reports()).toEqual([drained(FIRST, 1)]);
    expect(state.troubles).toHaveLength(1);
    // the journal takes this word once for each server, so the tracker is told every time
    expect(state.troubles[0]).toEqual(['ops.handover', expect.stringContaining(FIRST), 'warning', { step: 'review' }, { everyTime: true }]);
  });
});

describe('a start nobody knows the end of', () => {
  it.each(['run', 'change'])('is settled once the engine is quiet: a %s has no effect anywhere else', async (kind) => {
    draining(FIRST);
    const id = start(FIRST, kind);

    expect(await drainServers(NOW)).toEqual(came(1, 0));

    expect(settled()).toEqual([{ p_ticket: id, p_org: ORG, p_outcome: 'settled' }]);
    expect(reports()).toEqual([drained(FIRST, 0)]);
    expect(state.troubles).toEqual([]);
  });

  it('is counted when it was a publication: only its platform knows, and the server cannot tell', async () => {
    draining(FIRST);
    start(FIRST, 'publication');
    const run = start(FIRST, 'run');

    expect(await drainServers(NOW)).toEqual(came(1, 0));

    expect(settled()).toEqual([{ p_ticket: run, p_org: ORG, p_outcome: 'settled' }]);
    expect(reports()).toEqual([drained(FIRST, 1)]);
    expect(state.troubles).toHaveLength(1);
  });

  it('is counted with the rest on an engine that never went quiet', async () => {
    draining(FIRST, { moved_at: ago(DRAIN_LIMIT_MS) });
    start(FIRST, 'run');
    start(FIRST, 'publication');
    state.isIdle.mockResolvedValue(SILENT);

    await drainServers(NOW);

    expect(settled()).toEqual([]);
    expect(reports()).toEqual([drained(FIRST, 3)]);
  });

  it('on another server is that server’s', async () => {
    draining(FIRST);
    start(SECOND, 'publication');

    await drainServers(NOW);
    expect(reports()).toEqual([drained(FIRST, 0)]);
  });

  it('that cannot be settled now leaves its server for the next minute, never for a person', async () => {
    draining(FIRST);
    start(FIRST, 'run');
    state.db.functions.ops_start_close = () => ({ data: null, error: { code: '08006', message: 'connection reset' } });

    expect(await drainServers(NOW)).toEqual(came(0, 0, 1));
    expect(reports()).toEqual([]);
  });
});

describe('a clip a platform is still taking', () => {
  const TICKET_MS = CLIP_TICKET_TTL_SECONDS * 1000;
  const RUN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const publication = (status: string, overrides: Row = {}): void => {
    state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: connectionOf(FIRST) }];
    state.db.tables.publications = [{ id: 'p-1', org_id: ORG, run_id: RUN, account_id: 'a-1', status, external_id: null, options: {}, ...overrides }];
  };

  it('is waited for while its address may still be opened: it is read off the server', async () => {
    draining(FIRST, { moved_at: ago(TICKET_MS - 1) });
    publication('processing');

    expect(await drainServers(NOW)).toEqual(came(0, 1));
    expect(reports()).toEqual([]);
  });

  it('is waited for no longer than that address lasts', async () => {
    draining(FIRST, { moved_at: ago(TICKET_MS) });
    publication('processing');

    expect(await drainServers(NOW)).toEqual(came(1, 0));
  });

  it.each(['scheduled', 'testing'])('is not one that is %s: the server is not read for it, and it is left as it is', async (status) => {
    draining(FIRST, { moved_at: ago(MINUTE) });
    publication(status);

    expect(await drainServers(NOW)).toEqual(came(1, 0));
    expect(state.db.queries.some((query) => query.table === 'publications' && query.op !== 'select')).toBe(false);
  });

  it('from another server holds nothing up', async () => {
    draining(FIRST, { moved_at: ago(MINUTE) });
    publication('processing');
    state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: connectionOf(SECOND) }];

    expect(await drainServers(NOW)).toEqual(came(1, 0));
  });
});

describe('a minute that cannot tell', () => {
  it.each(['', '0', 'true'])('says and asks nothing with the fence off (%j)', async (value) => {
    vi.stubEnv('OPS_START_FENCE', value);
    draining(FIRST);

    expect(await drainServers(NOW)).toEqual(came(0, 0));
    expect(state.db.queries).toEqual([]);
    expect(state.db.calls).toEqual([]);
  });

  it.each(['ops_allocations', 'ops_reports'])('fails when %s cannot be read', async (table) => {
    draining(FIRST);
    state.db.failures[table] = { code: '08006', message: 'connection reset' };

    expect(await drainServers(NOW)).toMatchObject({ ok: false });
    expect(reports()).toEqual([]);
  });

  it.each(['ops_starts', 'managed_servers', 'engine_connections', 'publications'])('says nothing of a server when its %s cannot be read, however long it has waited', async (table) => {
    draining(FIRST, { moved_at: ago(table === 'publications' ? MINUTE : 2 * DRAIN_LIMIT_MS) });
    state.db.failures[table] = { code: '08006', message: 'connection reset' };

    expect(await drainServers(NOW)).toEqual(came(0, 0, 1));
    expect(reports()).toEqual([]);
  });

  it('is one server’s alone: a key that cannot be opened stops no other drain, and is told', async () => {
    draining(FIRST);
    draining(SECOND);
    state.isIdle.mockImplementation(async ({ apiKey }: { apiKey: string }) => {
      if (apiKey === 'key-1') throw new Error('unable to authenticate data');
      return IDLE;
    });

    expect(await drainServers(NOW)).toEqual(came(1, 0, 1));
    expect(reports()).toEqual([drained(SECOND, 0)]);
    expect(state.troubles).toEqual([['ops.handover', expect.stringContaining(FIRST), 'error', { step: 'drain' }, { cause: expect.any(Error) }]]);
  });

  it('counts a server that moved on meanwhile nowhere, and one whose report was refused as failed', async () => {
    draining(FIRST);
    draining(SECOND);
    state.db.functions.ops_report = ({ p_server }) => (p_server === FIRST ? { data: 'stale', error: null } : { data: 'no such word', error: null });

    expect(await drainServers(NOW)).toEqual(came(0, 0, 1));
  });

  it('takes twenty servers, the ones waiting longest first', async () => {
    for (let n = 0; n < 21; n += 1) draining(`6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f${String(n + 10)}`, { moved_at: ago((n + 1) * 10 * MINUTE) });

    expect(await drainServers(NOW)).toEqual(came(20, 0));
    const newest = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f10';
    expect(reports().some((args) => (args as { p_server: string }).p_server === newest)).toBe(false);
  });
});

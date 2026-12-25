import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EngineResult } from '@/lib/engines/port';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * When a release may be begun on a server (ADR-227), at its seam: an in-memory Supabase plays the journal and a stub the
 * engine. What is promised: only work that is known to be under way holds a release; it is held for six hours at most and
 * is then put off, never run over the work; its operator's word alone runs over it; and what cannot be read is no word at
 * all, so nothing is begun on it.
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

const { momentOf, HELD_FOR_MS } = await import('./release-moment');

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const HOUR = 60 * 60_000;
const at = (ms: number): string => new Date(ms).toISOString();
const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13';
const ANOTHER_SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f14';
const ORG = '11111111-1111-4111-8111-111111111111';
const ANOTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONNECTION = 'c1111111-1111-4111-8111-111111111111';
const IDLE: EngineResult<boolean> = { ok: true, value: true };
const BUSY: EngineResult<boolean> = { ok: true, value: false };
const SILENT: EngineResult<boolean> = { ok: false, error: { kind: 'unreachable', detail: 'timeout' } };
const WAITING = { server: SERVER, release: 7 };

/** Release 7 of the server, kept an hour ago unless told, on the engine the server runs. */
function kept(release: Row = {}): void {
  state.db.tables.ops_releases = [
    { server_id: SERVER, org_id: ORG, sequence: 7, kept_at: at(NOW - HOUR), over_work: false, ended: null, ...release },
    { server_id: SERVER, org_id: ORG, sequence: 6, kept_at: at(NOW - 9 * HOUR), over_work: true, ended: 'healthy' },
    { server_id: ANOTHER_SERVER, org_id: ANOTHER_ORG, sequence: 7, kept_at: at(NOW - 9 * HOUR), over_work: true, ended: null },
  ];
  state.db.tables.managed_servers = [{ id: SERVER, org_id: ORG, connection_id: CONNECTION, status: 'ready' }];
  state.db.tables.engine_connections = [
    { id: CONNECTION, org_id: ORG, engine: 'n8n', base_url: 'https://engine.example.com', api_key_ciphertext: 'sealed(key)' },
  ];
}

const start = (overrides: Row = {}): Row => ({
  id: 's-1',
  server_id: SERVER,
  org_id: ORG,
  generation: 1,
  kind: 'run',
  opened_at: at(NOW - 1000),
  expires_at: at(NOW + 1),
  unknown_at: null,
  ...overrides,
});

const endedOf = (sequence: number): unknown => state.db.tables.ops_releases?.find((row) => row.server_id === SERVER && row.sequence === sequence)?.ended;
const putOffs = () => state.db.calls.filter((call) => call.fn === 'ops_release_put_off');

beforeEach(() => {
  state.db = fakeDatabase();
  // as `0054` writes it: the first word on how a release ended stands
  state.db.functions.ops_release_put_off = ({ p_server, p_sequence }) => {
    const row = state.db.tables.ops_releases?.find((each) => each.server_id === p_server && each.sequence === p_sequence);
    if (!row) return { data: 'unknown', error: null };
    row.ended ??= 'customer_busy';
    return { data: row.ended === 'customer_busy' ? 'written' : 'settled', error: null };
  };
  state.troubles = [];
  state.refused.clear();
  state.isIdle = vi.fn(async () => IDLE);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a release of a server nobody works on', () => {
  it('may be begun now, once its engine says that nothing is under way', async () => {
    kept();
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(state.isIdle).toHaveBeenCalledExactlyOnceWith({ baseUrl: 'https://engine.example.com', apiKey: 'key' });
  });

  it.each([
    ['does not answer', () => state.isIdle.mockResolvedValue(SILENT)],
    ['cannot be asked: its key does not open', () => state.isIdle.mockRejectedValue(new Error('unable to authenticate data'))],
    ['has an address its key may not go to', () => state.refused.add('https://engine.example.com')],
    ['is not connected any more', () => (state.db.tables.engine_connections = [])],
    ['was never connected', () => (state.db.tables.managed_servers = [{ id: SERVER, org_id: ORG, connection_id: null, status: 'ready' }])],
  ])('is not held for an engine that %s: the release may be its cure', async (_what, arrange) => {
    kept();
    arrange();
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(state.troubles).toEqual([]);
  });

  it('is looked at within its own organization alone', async () => {
    kept();
    state.db.tables.ops_starts = [start({ org_id: ANOTHER_ORG }), start({ server_id: ANOTHER_SERVER })];
    expect(await momentOf(WAITING, NOW)).toBe('now');
    for (const query of state.db.queries.filter((each) => each.table !== 'ops_releases')) expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG]);
  });
});

describe('a release that would stop its customer’s work', () => {
  it('waits while the engine says that a run is under way', async () => {
    kept();
    state.isIdle.mockResolvedValue(BUSY);
    expect(await momentOf(WAITING, NOW)).toBe('later');
    expect(putOffs()).toEqual([]);
  });

  it('waits for a start that may still arrive, which the engine cannot know of, and no longer than its lease lasts', async () => {
    kept();
    state.db.tables.ops_starts = [start()];
    expect(await momentOf(WAITING, NOW)).toBe('later');
    expect(state.isIdle).not.toHaveBeenCalled();
    expect(await momentOf(WAITING, NOW + 1)).toBe('now');
  });

  it('is put off, not run over a run that never ends, once it has waited six hours, and a person is told', async () => {
    kept({ kept_at: at(NOW) });
    state.isIdle.mockResolvedValue(BUSY);
    for (const hour of [0, 1, 2, 3, 4, 5]) expect(await momentOf(WAITING, NOW + hour * HOUR)).toBe('later');
    expect(await momentOf(WAITING, NOW + 6 * HOUR - 1)).toBe('later');
    expect(endedOf(7)).toBeNull();
    expect(state.troubles).toEqual([]);

    expect(await momentOf(WAITING, NOW + 6 * HOUR)).toBe('ended');
    expect(endedOf(7)).toBe('customer_busy');
    expect(putOffs()).toMatchObject([{ args: { p_server: SERVER, p_sequence: 7 } }]);
    expect(putOffs()[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
    expect(state.troubles).toEqual([
      ['ops.agent', expect.stringContaining(`release 7 of ${SERVER} is put off`), 'error', { ask: 'newest', why: 'customer_busy' }, { everyTime: true }],
    ]);
  });

  it('is not put off for having waited long, but for work that is still there: a quiet server takes it at any hour', async () => {
    kept({ kept_at: at(NOW - 20 * HOUR) });
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(putOffs()).toEqual([]);
  });

  it('runs over it when its operator said so as it was issued, and nobody is asked', async () => {
    kept({ over_work: true });
    state.isIdle.mockResolvedValue(BUSY);
    state.db.tables.ops_starts = [start()];
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(state.db.queries.map((query) => query.table)).toEqual(['ops_releases']);
    expect(state.isIdle).not.toHaveBeenCalled();
  });

  it('is nobody’s to put off once another word stands, or its server moved on meanwhile', async () => {
    state.isIdle.mockResolvedValue(BUSY);
    for (const [word, moment] of [
      ['settled', 'ended'],
      ['unknown', 'later'],
    ]) {
      kept({ kept_at: at(NOW - HELD_FOR_MS) });
      state.db.functions.ops_release_put_off = () => ({ data: word, error: null });
      expect({ word, moment: await momentOf(WAITING, NOW) }).toEqual({ word, moment });
    }
    expect(state.troubles).toEqual([]);
  });
});

describe('a moment that cannot be told', () => {
  it.each(['ops_releases', 'ops_starts', 'managed_servers', 'engine_connections'])('is no moment to begin in when %s cannot be read', async (table) => {
    kept();
    state.db.failures[table] = { code: '08006', message: 'connection reset' };
    expect(await momentOf(WAITING, NOW)).toBeNull();
    // the database's own refusal was told at its own door
    expect(state.troubles).toEqual([]);
  });

  it('is none for a release the journal does not hold, or one put off in a word it does not know, and a person is told', async () => {
    kept();
    expect(await momentOf({ server: SERVER, release: 8 }, NOW)).toBeNull();
    kept({ kept_at: at(NOW - HELD_FOR_MS) });
    state.isIdle.mockResolvedValue(BUSY);
    state.db.functions.ops_release_put_off = () => ({ data: 'perhaps', error: null });
    expect(await momentOf(WAITING, NOW)).toBeNull();
    expect(state.troubles.map(([site, , level, tags]) => ({ site, level, tags }))).toEqual([
      { site: 'ops.agent', level: 'error', tags: { ask: 'newest', why: 'unread' } },
      { site: 'ops.agent', level: 'error', tags: { ask: 'newest', why: 'unread' } },
    ]);
  });

  it('is none when the word that puts it off could not be written', async () => {
    kept({ kept_at: at(NOW - HELD_FOR_MS) });
    state.isIdle.mockResolvedValue(BUSY);
    state.db.functions.ops_release_put_off = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    expect(await momentOf(WAITING, NOW)).toBeNull();
  });
});

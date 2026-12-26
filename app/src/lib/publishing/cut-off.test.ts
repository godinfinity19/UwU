import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';

/**
 * The sends nobody heard the end of (W-90), at `endCutOffSends`: a publication still `uploading` an hour after its
 * last touch is ended in words that say what is known, its page hears of it and so does somebody here, by its ids. One
 * a sender may still be at, or wrote itself meanwhile, is left; another organisation's rows stand beside this one's;
 * and nothing that fails here is thrown at the minute that calls it.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const RUN = '77777777-7777-4777-8777-777777777777';
const pub = (n: number): string => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const NOW = Date.parse('2026-12-26T06:00:00.000Z');
const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, live: vi.fn(), told: [] as unknown[][] }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/live/publish', () => ({ publishLive: async (...told: unknown[]) => state.live(...told) }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));

const { endCutOffSends } = await import('./cut-off');

const sending = (n: number, updatedAt: string, overrides: Row = {}): Row => ({
  id: pub(n),
  org_id: ORG,
  account_id: 'a0000000-0000-4000-8000-000000000001',
  run_id: RUN,
  clip_number: n,
  status: 'uploading',
  error: null,
  updated_at: updatedAt,
  ...overrides,
});
const row = (n: number): Row | undefined => state.db.tables.publications?.find((kept) => kept.id === pub(n));
const coverOf = (n: number): string => `covers/${ORG}/${pub(n)}.jpg`;

let logged: () => string;

beforeEach(() => {
  state.db = fakeDatabase();
  state.live.mockReset();
  state.told = [];
  logged = serverLog();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the sends nobody heard the end of', () => {
  it('ends one last touched over an hour ago: failed, in words that say it may be up', async () => {
    state.db.tables.publications = [sending(9, minutesAgo(61))];

    expect(await endCutOffSends({ now: NOW })).toBe(1);

    expect(row(9)).toMatchObject({ status: 'failed', error: 'pub.err.cutOff' });
  });

  it('leaves one a sender may still be at, and every state but the sending one', async () => {
    state.db.tables.publications = [
      sending(1, minutesAgo(59)),
      sending(2, minutesAgo(600), { status: 'processing' }),
      sending(3, minutesAgo(600), { status: 'scheduled' }),
      sending(4, minutesAgo(600), { status: 'published' }),
    ];

    expect(await endCutOffSends({ now: NOW })).toBe(0);

    expect(state.db.tables.publications.map((kept) => kept.status)).toEqual(['uploading', 'processing', 'scheduled', 'published']);
    expect(state.told).toEqual([]);
    expect(state.live).not.toHaveBeenCalled();
  });

  it('tells somebody here of each, by its ids and since when, as a warning', async () => {
    state.db.tables.publications = [sending(9, minutesAgo(30_000)), sending(10, minutesAgo(90))];

    await endCutOffSends({ now: NOW });

    expect(state.told).toHaveLength(2);
    for (const [index, n] of [9, 10].entries()) {
      const [where, line, level, tags, options] = state.told[index] ?? [];
      expect([where, level, tags, options]).toEqual(['publish.failed', 'warning', { why: 'pub.err.cutOff' }, { everyTime: true }]);
      for (const named of [pub(n), `clip ${n}`, RUN, String(row(n)?.account_id)]) expect(line).toContain(named);
    }
    expect(state.told[0]?.[1]).toContain(minutesAgo(30_000));
  });

  it('ends each in its own organisation, whose open pages read it again', async () => {
    state.db.tables.publications = [sending(1, minutesAgo(90)), sending(2, minutesAgo(80), { org_id: OTHER_ORG })];

    expect(await endCutOffSends({ now: NOW })).toBe(2);

    const writes = queriesBy(state.db, 'admin').filter((query) => query.op === 'update');
    expect(writes.map((write) => write.filters.find(([column]) => column === 'org_id'))).toEqual([
      ['org_id', 'eq', ORG],
      ['org_id', 'eq', OTHER_ORG],
    ]);
    expect(state.live.mock.calls).toEqual([
      [ORG, 'runs'],
      [OTHER_ORG, 'runs'],
    ]);
  });

  it('leaves one whose sender wrote between the read and this end, that it is up or only that it goes on', async () => {
    state.db.tables.publications = [sending(1, minutesAgo(90)), sending(2, minutesAgo(80))];
    state.db.beforeWrite = () => {
      state.db.tables.publications = [sending(1, minutesAgo(90), { status: 'published' }), sending(2, minutesAgo(0))];
    };

    expect(await endCutOffSends({ now: NOW })).toBe(0);

    expect(row(1)).toMatchObject({ status: 'published', error: null });
    expect(row(2)).toMatchObject({ status: 'uploading', error: null });
    expect(state.told).toEqual([]);
  });

  it('lets go the cover kept for one it ends, and of no other', async () => {
    state.db.tables.publications = [sending(1, minutesAgo(90)), sending(2, minutesAgo(10))];
    for (const n of [1, 2]) state.db.objects[coverOf(n)] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };

    await endCutOffSends({ now: NOW });

    expect(Object.keys(state.db.objects)).toEqual([coverOf(2)]);
  });

  it('ends the longest left first, twenty-five a minute, and none that ended long ago takes a place among them', async () => {
    const ended = Array.from({ length: 25 }, (_, n) => sending(100 + n, minutesAgo(50_000), { status: 'published' }));
    state.db.tables.publications = [...ended, ...Array.from({ length: 30 }, (_, n) => sending(n + 1, minutesAgo(100 + n)))];

    expect(await endCutOffSends({ now: NOW })).toBe(25);

    const left = state.db.tables.publications.filter((kept) => kept.status === 'uploading').map((kept) => kept.clip_number);
    expect(left).toEqual([1, 2, 3, 4, 5]);
  });

  it('ends none it could not read, tells of none it could not write, and says both in the log', async () => {
    state.db.tables.publications = [sending(1, minutesAgo(90))];
    state.db.failures['publications:select'] = { code: '08006', message: 'database unreachable' };
    expect(await endCutOffSends({ now: NOW })).toBe(0);
    expect(logged()).toContain('could not be read');

    state.db.failures = { 'publications:update': { code: '08006', message: 'database unreachable' } };
    expect(await endCutOffSends({ now: NOW })).toBe(0);
    expect(logged()).toContain(`publication ${pub(1)}`);

    expect(row(1)).toMatchObject({ status: 'uploading', error: null });
    expect(state.told).toEqual([]);
  });

  it('tells what broke by its lane, and never throws it at the minute', async () => {
    const broke = new Error('no room to publish in');
    state.db.tables.publications = [sending(1, minutesAgo(90))];
    state.live.mockImplementation(() => {
      throw broke;
    });

    expect(await endCutOffSends({ now: NOW })).toBe(0);

    // what was ended is told before anything else can break
    expect(state.told.map(([where]) => where)).toEqual(['publish.failed', 'minute.failed']);
    expect(state.told[1]?.slice(2)).toEqual(['error', { lane: 'publishing', op: 'cut-off' }, { cause: broke }]);
  });
});

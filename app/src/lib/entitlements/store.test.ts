import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

import { TEMPLATE_ORDER } from '@/lib/templates/catalog';

import { rightsFor } from './grants';

/**
 * The record of grant events, as the server reaches it (ADR-189, W-222 (a) (b) (d)): an in-memory Supabase plays the
 * table. What is promised: an event is parsed at this door with every text and list bounded, and one that does not
 * parse writes nothing; a delivery of an event already recorded is a repeat and writes nothing twice, while the same
 * key with other contents, or a grant id already granted, is a conflict; every row is written with its organisation
 * and read only by it, but for one question a grant id asks of every organisation, since it is one namespace across
 * them (ADR-184): a change or a revoke that names a grant another organisation was granted is refused, and a grant whose
 * id another organisation's events already name is recorded and reported, both as misrouted; and an organisation's
 * rights are folded from its own events in the order they were recorded, at most `MOST_EVENTS` of them, with any row
 * that does not parse failing the whole read, because a skipped revoke would leave a right standing. A grant from the
 * test source is recorded only where a deliberate setting allows it (W-222 (c)), so a build that is sold gives none.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { MOST_EVENTS, ledgerOf, recordGrant } = await import('./store');

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const NOW = Date.parse('2026-12-21T10:00:00Z');

const granted = {
  kind: 'granted',
  key: 'evt-1',
  org: ORG,
  grant: 'grant-1',
  products: ['content-repost'],
  allowance: null,
  source: 'test',
  endsAt: null,
} as const;

const refund = { kind: 'revoked', key: 'evt-2', org: ORG, grant: 'grant-1', reason: 'refund' } as const;

/** A row as the table holds it, with the identity Postgres gave it. */
function rowOf(id: number, event: Record<string, unknown>): Row {
  const { key, org, grant, kind, ...body } = event;
  return { id, key, org_id: org, grant_id: grant, kind, body, recorded_at: '2026-12-21T10:00:00Z' };
}

const rows = (): Row[] => state.db.tables.grant_events ?? [];

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.unique = { grant_events: ['key'] };
  state.troubles = [];
  vi.stubEnv('ALLOW_TEST_GRANTS', '1');
});

afterEach(() => vi.unstubAllEnvs());

describe('recording a grant event', () => {
  it('writes it as a row of its own organisation, the rest of the event its body', async () => {
    expect(await recordGrant(granted)).toEqual({ kind: 'recorded' });
    expect(rows()).toEqual([
      {
        key: 'evt-1',
        org_id: ORG,
        grant_id: 'grant-1',
        kind: 'granted',
        body: { products: ['content-repost'], allowance: null, source: 'test', endsAt: null },
      },
    ]);
    expect(state.db.queries.map((query) => [query.client, query.table, query.op])).toEqual([
      ['admin', 'grant_events', 'select'],
      ['admin', 'grant_events', 'insert'],
    ]);
  });

  it.each([
    ['an unknown kind', { ...refund, kind: 'renewed' }],
    ['a source that is not the test adapter', { ...granted, source: 'paid' }],
    ['an organisation that is not an id', { ...granted, org: 'org-1' }],
    ['an empty key', { ...granted, key: '' }],
    ['a key of 201 characters', { ...granted, key: 'k'.repeat(201) }],
    ['a grant id of 201 characters', { ...granted, grant: 'g'.repeat(201) }],
    ['a product nobody sells', { ...granted, products: ['no-such-workflow'] }],
    ['more products than the catalogue holds', { ...granted, products: [...TEMPLATE_ORDER, 'content-repost'] }],
    ['units that are not whole', { ...granted, allowance: { ceiling: 'basic', units: 1.5 } }],
    ['units beyond any package', { ...granted, allowance: { ceiling: 'high', units: 1_001 } }],
    ['a tier the company does not rank', { ...granted, allowance: { ceiling: 'premium', units: 3 } }],
    ['an end that is not a moment', { ...granted, endsAt: -1 }],
    ['a change with no moment', { kind: 'changed', key: 'evt-3', org: ORG, grant: 'grant-1', products: [], allowance: null }],
    ['a reason nobody gives', { ...refund, reason: 'whim' }],
    ['a field the event does not have', { ...refund, note: 'kept anyway' }],
    ['nothing', null],
  ])('refuses %s and writes nothing', async (_, input) => {
    expect(await recordGrant(input)).toEqual({ kind: 'refused', why: 'malformed' });
    expect(state.db.queries).toEqual([]);
  });

  it('takes the same event delivered again as a repeat, writes it once, and reads back only its own organisation', async () => {
    expect(await recordGrant(granted)).toEqual({ kind: 'recorded' });
    expect(await recordGrant(granted)).toEqual({ kind: 'repeat' });
    expect(rows()).toHaveLength(1);
    const readBack = state.db.queries.filter((query) => query.filters.some(([column]) => column === 'key'));
    expect(readBack.map((query) => query.filters)).toEqual([
      [
        ['org_id', 'eq', ORG],
        ['key', 'eq', 'evt-1'],
      ],
    ]);
  });

  it('refuses the same key with other contents, and keeps what was recorded first', async () => {
    expect(await recordGrant(refund)).toEqual({ kind: 'recorded' });
    expect(await recordGrant({ ...refund, reason: 'chargeback' })).toEqual({ kind: 'refused', why: 'conflict' });
    expect(rows().map((row) => row.body)).toEqual([{ reason: 'refund' }]);
  });

  it('refuses a key another organisation recorded, without reading its event', async () => {
    state.db.tables.grant_events = [rowOf(1, { ...refund, org: OTHER_ORG })];
    expect(await recordGrant(refund)).toEqual({ kind: 'refused', why: 'conflict' });
    expect(rows()).toHaveLength(1);
  });

  it('refuses a grant id another event granted', async () => {
    state.db.failures['grant_events:insert'] = { code: '23505', message: 'duplicate key value violates unique constraint "grant_events_one_grant"' };
    expect(await recordGrant(granted)).toEqual({ kind: 'refused', why: 'conflict' });
  });

  it.each([
    ['a change', { kind: 'changed', key: 'evt-5', org: ORG, grant: 'grant-theirs', from: NOW, products: [], allowance: null }],
    ['a revoke', { ...refund, grant: 'grant-theirs' }],
  ])('refuses %s that names a grant another organisation was granted, and reports it as misrouted', async (_, event) => {
    state.db.tables.grant_events = [rowOf(1, { ...granted, key: 'evt-theirs', org: OTHER_ORG, grant: 'grant-theirs' })];
    expect(await recordGrant(event)).toEqual({ kind: 'refused', why: 'conflict' });
    expect(rows()).toHaveLength(1);
    expect(state.troubles.map(([where]) => where)).toEqual(['entitlements.foreign']);
    const [check] = state.db.queries;
    expect(check?.filters).toEqual([
      ['grant_id', 'eq', 'grant-theirs'],
      ['org_id', 'neq', ORG],
      ['kind', 'eq', 'granted'],
    ]);
  });

  it('records a grant whose id another organisation’s revoke already names, and reports the revoke as misrouted once', async () => {
    state.db.tables.grant_events = [rowOf(1, { ...refund, key: 'evt-astray', org: OTHER_ORG })];
    expect(await recordGrant(granted)).toEqual({ kind: 'recorded' });
    expect(await recordGrant(granted)).toEqual({ kind: 'repeat' });
    expect(rows()).toHaveLength(2);
    expect(state.troubles.map(([where]) => where)).toEqual(['entitlements.foreign']);
  });

  it('refuses a grant another organisation was granted, and reports it as misrouted', async () => {
    state.db.tables.grant_events = [rowOf(1, { ...granted, key: 'evt-theirs', org: OTHER_ORG })];
    state.db.failures['grant_events:insert'] = { code: '23505', message: 'duplicate key value violates unique constraint "grant_events_one_grant"' };
    expect(await recordGrant(granted)).toEqual({ kind: 'refused', why: 'conflict' });
    expect(state.troubles.map(([where]) => where)).toEqual(['entitlements.foreign']);
  });

  it('records a revoke whose grant nobody holds yet, for its grant to meet when it comes, and reports nothing', async () => {
    expect(await recordGrant(refund)).toEqual({ kind: 'recorded' });
    expect(await recordGrant(granted)).toEqual({ kind: 'recorded' });
    expect(state.troubles).toEqual([]);
  });

  it('says the event is unwritten when it cannot ask whether another organisation holds the grant, and writes nothing', async () => {
    state.db.failures['grant_events:select'] = { code: '08006', message: 'connection failure' };
    expect(await recordGrant(refund)).toEqual({ kind: 'unwritten' });
    expect(rows()).toEqual([]);
  });

  it('says the event is unwritten when the database does not answer, and the same event sent again is recorded', async () => {
    state.db.failures['grant_events:insert'] = { code: '08006', message: 'connection failure' };
    expect(await recordGrant(granted)).toEqual({ kind: 'unwritten' });
    delete state.db.failures['grant_events:insert'];
    expect(await recordGrant(granted)).toEqual({ kind: 'recorded' });
    expect(rows()).toHaveLength(1);
  });

  it('says the event is unwritten when a refused key cannot be read back, since a repeat and a conflict look alike', async () => {
    expect(await recordGrant(granted)).toEqual({ kind: 'recorded' });
    state.db.beforeWrite = () => {
      state.db.failures['grant_events:select'] = { code: '08006', message: 'connection failure' };
    };
    expect(await recordGrant(granted)).toEqual({ kind: 'unwritten' });
  });
});

describe('a grant from the test source, in a build that is sold', () => {
  it.each([undefined, '', '0', 'true', 'yes'])('is refused while the setting is %j, and nothing is asked or written', async (value) => {
    vi.stubEnv('ALLOW_TEST_GRANTS', value);
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await recordGrant(granted)).toEqual({ kind: 'refused', why: 'test-source' });
    expect(state.db.queries).toEqual([]);
    expect(log.mock.calls).toEqual([[expect.stringContaining('evt-1')]]);
    log.mockRestore();
  });

  it('can still be ended: a revoke is recorded whatever the setting', async () => {
    vi.stubEnv('ALLOW_TEST_GRANTS', undefined);
    expect(await recordGrant(refund)).toEqual({ kind: 'recorded' });
  });
});

describe('reading an organisation’s rights', () => {
  it('folds its own events in the order they were recorded, and never another organisation’s', async () => {
    state.db.tables.grant_events = [
      rowOf(3, refund),
      rowOf(2, { ...granted, key: 'evt-theirs', org: OTHER_ORG, grant: 'grant-theirs' }),
      rowOf(1, granted),
    ];
    const read = await ledgerOf(ORG);
    if (!read.ok) throw new Error(`the ledger was not read: ${read.why}`);
    expect([...read.ledger.grants.keys()]).toEqual(['grant-1']);
    expect(read.ledger.grants.get('grant-1')?.revoked).toEqual({ reason: 'refund', key: 'evt-2' });
    expect(rightsFor(read.ledger, ORG, 'content-repost', NOW).has).toBe(false);
    const [query] = state.db.queries;
    expect(query?.filters).toEqual([['org_id', 'eq', ORG]]);
  });

  it('applies two changes by the order they were recorded, not the order the table hands them back in', async () => {
    const change = (key: string, product: string) => ({ kind: 'changed', key, org: ORG, grant: 'grant-1', from: NOW - 1, products: [product], allowance: null });
    state.db.tables.grant_events = [rowOf(3, change('evt-later', 'daily-report')), rowOf(2, change('evt-earlier', 'lead-capture')), rowOf(1, granted)];
    const read = await ledgerOf(ORG);
    if (!read.ok) throw new Error(`the ledger was not read: ${read.why}`);
    expect(rightsFor(read.ledger, ORG, 'daily-report', NOW).has).toBe(true);
    expect(rightsFor(read.ledger, ORG, 'lead-capture', NOW).has).toBe(false);
  });

  it('reads at most MOST_EVENTS events, under the row cap PostgREST puts on every read', async () => {
    state.db.maxRows = 1_000;
    const revokes = (n: number) => Array.from({ length: n }, (_, i) => rowOf(i + 1, { ...refund, key: `evt-${i + 1}` }));
    state.db.tables.grant_events = revokes(MOST_EVENTS);
    expect((await ledgerOf(ORG)).ok).toBe(true);
    state.db.tables.grant_events = revokes(MOST_EVENTS + 1);
    expect(await ledgerOf(ORG)).toEqual({ ok: false, why: 'too-many' });
    expect(MOST_EVENTS + 1).toBeLessThanOrEqual(state.db.maxRows);
    expect(state.troubles).toEqual([['entitlements.ledger', expect.stringContaining(ORG), 'error', { why: 'too-many' }]]);
  });

  it('fails the whole read on a row that does not parse, rather than leave a revoked right standing', async () => {
    state.db.tables.grant_events = [rowOf(1, granted), rowOf(2, { ...refund, reason: 'whim' })];
    expect(await ledgerOf(ORG)).toEqual({ ok: false, why: 'malformed' });
    expect(state.troubles).toEqual([['entitlements.ledger', expect.stringContaining(ORG), 'error', { why: 'malformed' }]]);
  });

  it('says the ledger is unread when the database does not answer', async () => {
    state.db.failures['grant_events:select'] = { code: '08006', message: 'connection failure' };
    expect(await ledgerOf(ORG)).toEqual({ ok: false, why: 'unread' });
  });

  it.each(['42P01', 'PGRST205'])('says apart that the record is not on this database yet (%s), in one line of the server’s log', async (code) => {
    const line = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.failures['grant_events:select'] = { code, message: 'not in the schema cache' };
    expect(await ledgerOf(ORG)).toEqual({ ok: false, why: 'absent' });
    expect(line).toHaveBeenCalledTimes(1);
    expect(state.troubles).toEqual([]);
    line.mockRestore();
  });
});

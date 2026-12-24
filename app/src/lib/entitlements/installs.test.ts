import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { TemplateId } from '@/lib/templates/catalog';

import type { TierId } from './tiers';

/**
 * What an organisation has installed, as the server reads and writes it (W-222 (e), migration 0053): an in-memory
 * Supabase plays the table and its doors. What is promised: a decision is made from the version read before the rows it
 * counted, so a write that lands between the two makes it stale and never lets it overspend; a door that answers
 * `stale` is decided again from what is there now, a bounded number of times; a press sent again is the install it
 * already made; and a record that cannot be read whole installs nothing.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][], tiers: new Map<string, string>() }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));
vi.mock('@/lib/templates/catalog', async (original) => ({
  ...(await original<typeof import('@/lib/templates/catalog')>()),
  decidedTiers: () => state.tiers,
}));

const { installProduct, installsOf, MOST_INSTALLS, uninstallProduct } = await import('./installs');

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const NOW = Date.parse('2026-12-24T10:00:00Z');
const PRESS = '22222222-2222-4222-8222-222222222222';
const installId = (n: number): string => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;

type Terms = { readonly products?: readonly TemplateId[]; readonly allowance?: { readonly ceiling: TierId; readonly units: number } | null };
const grantRow = (id: number, { products = [], allowance = null }: Terms, org = ORG): Row => ({
  id,
  key: `evt-${id}`,
  org_id: org,
  grant_id: `grant-${id}`,
  kind: 'granted',
  body: { products, allowance, source: 'test', endsAt: null },
});
const installRow = (n: number, more: Row = {}): Row => ({
  id: installId(n),
  org_id: ORG,
  product: 'daily-report',
  grant_id: 'grant-1',
  tier: 'basic',
  units: 1,
  revision: n,
  installed_at: '2026-12-20T09:30:00.123456+00:00',
  removed_at: null,
  ...more,
});

const doorCalls = () => state.db.calls.filter((call) => call.fn === 'product_install');
const tablesRead = () => state.db.queries.map((query) => query.table);

/** The door as 0053 writes it, over the fake's rows. */
function openDoor(before: (attempt: number) => void = () => undefined): void {
  state.db.functions.product_install = (args) => {
    before(doorCalls().length);
    const rows = (state.db.tables.product_installs ??= []);
    const version = Math.max(0, ...rows.filter((row) => row.org_id === args.p_org).map((row) => Number(row.revision)));
    if (args.p_seen !== version) return { data: 'stale', error: null };
    rows.push(
      installRow(version + 1, { id: args.p_install, product: args.p_product, grant_id: args.p_grant, tier: args.p_tier, units: args.p_units }),
    );
    return { data: 'installed', error: null };
  };
}

beforeEach(() => {
  state.db = fakeDatabase();
  state.troubles = [];
  state.tiers = new Map([
    ['daily-report', 'basic'],
    ['content-repost', 'medium'],
  ]);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());

describe('reading what an organisation has installed', () => {
  it('answers its own installs that were not removed, and the version of all its writes', async () => {
    state.db.tables.product_installs = [
      installRow(1),
      installRow(2, { product: 'content-repost', tier: null, units: 0 }),
      installRow(4, { removed_at: '2026-12-21T00:00:00+00:00' }),
      installRow(7, { org_id: OTHER_ORG }),
    ];
    const at = Date.parse('2026-12-20T09:30:00.123Z');
    expect(await installsOf(ORG)).toEqual({
      ok: true,
      version: 4,
      installed: [
        { id: installId(1), product: 'daily-report', drawsOn: 'grant-1', tier: 'basic', units: 1, at },
        { id: installId(2), product: 'content-repost', drawsOn: 'grant-1', tier: null, units: 0, at },
      ],
    });
    expect(state.db.queries.every((query) => query.filters.some(([column, test, value]) => column === 'org_id' && test === 'eq' && value === ORG))).toBe(true);
  });

  it('is at version 0 with nothing installed before its first install', async () => {
    expect(await installsOf(ORG)).toEqual({ ok: true, version: 0, installed: [] });
  });

  it('answers a version no newer than the rows it counted, when another install lands between the two reads', async () => {
    const rows = [installRow(1)];
    let reads = 0;
    Object.defineProperty(state.db.tables, 'product_installs', {
      get: () => {
        reads += 1;
        if (reads === 2) rows.push(installRow(2));
        return rows;
      },
    });
    const read = await installsOf(ORG);
    expect(read).toMatchObject({ ok: true, version: 1 });
    expect(read.ok && read.installed).toHaveLength(2);
  });

  it('fails the whole read on a row that does not parse, and on more than it counts, and says so once to the owner', async () => {
    state.db.tables.product_installs = [installRow(1), installRow(2, { product: 'no-such-workflow' })];
    expect(await installsOf(ORG)).toEqual({ ok: false, why: 'malformed' });
    state.db.tables.product_installs = Array.from({ length: MOST_INSTALLS + 1 }, (_, i) => installRow(i + 1));
    expect(await installsOf(ORG)).toEqual({ ok: false, why: 'too-many' });
    expect(state.troubles.map(([where, , , tags]) => [where, tags])).toEqual([
      ['entitlements.installs', { why: 'malformed' }],
      ['entitlements.installs', { why: 'too-many' }],
    ]);
  });

  it('tells a database without the record from one that did not answer', async () => {
    state.db.failures.product_installs = { code: 'PGRST205', message: 'not in the schema cache' };
    expect(await installsOf(ORG)).toEqual({ ok: false, why: 'absent' });
    state.db.failures.product_installs = { code: '08006', message: 'connection failure' };
    expect(await installsOf(ORG)).toEqual({ ok: false, why: 'unread' });
    expect(state.troubles).toEqual([]);
  });
});

describe('installing a workflow', () => {
  const press = { org: ORG, product: 'daily-report', id: PRESS, now: NOW } as const;

  it('writes what admission decided, against the version it decided from, once', async () => {
    state.db.tables.grant_events = [grantRow(1, { allowance: { ceiling: 'basic', units: 2 } })];
    state.db.tables.product_installs = [installRow(1)];
    openDoor();
    expect(await installProduct(press)).toEqual({ kind: 'installed' });
    expect(doorCalls().map((call) => call.args)).toEqual([
      { p_install: PRESS, p_org: ORG, p_seen: 1, p_product: 'daily-report', p_grant: 'grant-1', p_tier: 'basic', p_units: 1 },
    ]);
    expect(doorCalls()[0]?.headers).toEqual({ [IDEMPOTENT.header]: IDEMPOTENT.value });
  });

  it('decides again from what is there now when the installs moved, and refuses the units another install took', async () => {
    state.db.tables.grant_events = [grantRow(1, { allowance: { ceiling: 'basic', units: 1 } })];
    openDoor((attempt) => {
      if (attempt === 1) state.db.tables.product_installs = [installRow(1)];
    });
    expect(await installProduct(press)).toEqual({ kind: 'refused', why: 'allowance' });
    expect(doorCalls()).toHaveLength(1);
    expect(state.db.tables.product_installs).toHaveLength(1);
  });

  it('installs on its second try when what moved left it room', async () => {
    state.db.tables.grant_events = [grantRow(1, { allowance: { ceiling: 'basic', units: 2 } })];
    openDoor((attempt) => {
      if (attempt === 1) state.db.tables.product_installs = [installRow(1)];
    });
    expect(await installProduct(press)).toEqual({ kind: 'installed' });
    expect(doorCalls().map((call) => (call.args as { p_seen: number }).p_seen)).toEqual([0, 1]);
  });

  it('gives up after three tries on installs that move each time, having written nothing', async () => {
    state.db.tables.grant_events = [grantRow(1, { allowance: { ceiling: 'basic', units: 9 } })];
    state.db.functions.product_install = () => ({ data: 'stale', error: null });
    expect(await installProduct(press)).toEqual({ kind: 'busy' });
    expect(doorCalls()).toHaveLength(3);
  });

  it('answers a press sent again as the install it already made, though it took the last units', async () => {
    state.db.tables.grant_events = [grantRow(1, { allowance: { ceiling: 'basic', units: 1 } })];
    state.db.tables.product_installs = [installRow(1, { id: PRESS })];
    openDoor();
    expect(await installProduct(press)).toEqual({ kind: 'installed' });
    expect(doorCalls()).toEqual([]);
  });

  it('refuses a workflow whose tier the company has not decided, under any package', async () => {
    state.db.tables.grant_events = [grantRow(1, { allowance: { ceiling: 'high', units: 9 } })];
    state.tiers = new Map();
    openDoor();
    expect(await installProduct(press)).toEqual({ kind: 'refused', why: 'unranked' });
    expect(doorCalls()).toEqual([]);
  });

  it('installs a product its grant names, holding no units, whatever its tier', async () => {
    state.db.tables.grant_events = [grantRow(1, { products: ['daily-report'] })];
    state.tiers = new Map();
    openDoor();
    expect(await installProduct(press)).toEqual({ kind: 'installed' });
    expect(doorCalls()[0]?.args).toMatchObject({ p_grant: 'grant-1', p_tier: null, p_units: 0 });
  });

  it('says a press’s id is another install’s, and never that it is installed', async () => {
    state.db.tables.grant_events = [grantRow(1, { products: ['daily-report'] })];
    state.db.functions.product_install = () => ({ data: 'taken', error: null });
    expect(await installProduct(press)).toEqual({ kind: 'refused', why: 'taken' });
  });

  it.each(['grant_events', 'product_installs'])('writes nothing when %s cannot be read', async (table) => {
    state.db.tables.grant_events = [grantRow(1, { products: ['daily-report'] })];
    state.db.failures[table] = { code: '08006', message: 'connection failure' };
    openDoor();
    expect(await installProduct(press)).toEqual({ kind: 'unwritten' });
    expect(doorCalls()).toEqual([]);
  });

  it.each([
    ['an error', { data: null, error: { code: '08006', message: 'connection failure' } }],
    ['a word nobody knows', { data: 'perhaps', error: null }],
    ['a grant its own record does not hold', { data: 'ungranted', error: null }],
  ])('says it is unwritten, and tells the owner, when the door answers with %s', async (_, answer) => {
    state.db.tables.grant_events = [grantRow(1, { products: ['daily-report'] })];
    state.db.functions.product_install = () => answer;
    expect(await installProduct(press)).toEqual({ kind: 'unwritten' });
    expect(doorCalls()).toHaveLength(1);
    expect(state.troubles.map(([where]) => where)).toEqual(['entitlements.installs']);
  });
});

describe('removing an install', () => {
  it.each(['removed', 'missing'] as const)('answers the door’s word, %s, reading nothing', async (word) => {
    state.db.functions.product_uninstall = () => ({ data: word, error: null });
    expect(await uninstallProduct({ org: ORG, id: PRESS })).toBe(word);
    expect(state.db.calls).toEqual([
      { client: 'admin', fn: 'product_uninstall', args: { p_org: ORG, p_install: PRESS }, headers: { [IDEMPOTENT.header]: IDEMPOTENT.value } },
    ]);
    expect(tablesRead()).toEqual([]);
  });

  it('says it is unwritten, and tells the owner, when the door does not answer', async () => {
    state.db.functions.product_uninstall = () => ({ data: null, error: { code: '08006', message: 'connection failure' } });
    expect(await uninstallProduct({ org: ORG, id: PRESS })).toBe('unwritten');
    expect(state.troubles.map(([where]) => where)).toEqual(['entitlements.installs']);
  });
});

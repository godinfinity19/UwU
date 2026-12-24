import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { authCalls, fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * An account erased at its two doors (PRD-61, ADR-195): `planErasure` finds the account by its id or its address and
 * says what becomes of each of its organizations, and `eraseAccount` lets go of what lives outside the database through
 * the product's own disconnects, asks the database to erase, and deletes the account at Auth. The database's two
 * functions are played here by stubs that keep 0038's contract (the plan, the confirmed list, nothing connected left),
 * so the tests show the erasure lets go of everything before it asks, stops before anything moves when the plan says
 * no, and finishes on a second run after any step fails. Every line it logs names the run and the account, never the
 * address.
 */

const ACCOUNT = 'a1111111-1111-4111-8111-111111111111';
const ADDRESS = 'nora@shop.example.com';
const HERS = '11111111-1111-4111-8111-111111111111';
const SHARED = '22222222-2222-4222-8222-222222222222';
const CHANNEL = 'b0000000-0000-4000-8000-000000000001';
const PAGE = 'b0000000-0000-4000-8000-000000000002';
const INSTAGRAM = 'b0000000-0000-4000-8000-000000000003';
const THEIR_CHANNEL = 'b0000000-0000-4000-8000-000000000004';
const ENGINE = 'c0000000-0000-4000-8000-000000000001';
const THEIR_ENGINE = 'c0000000-0000-4000-8000-000000000002';
/** Three channels whose videos somebody agreed to have exported from Google (0049). */
const HER_EXPORT = `UC${'h'.repeat(22)}`;
const HER_EXPORT_THERE = `UC${'s'.repeat(22)}`;
const THEIR_EXPORT = `UC${'t'.repeat(22)}`;
const PARTNER = 'a3333333-3333-4333-8333-333333333333';
const CLIP = 'd0000000-0000-4000-8000-000000000001';
/** The platform administrator who asked for the erasure. */
const BY = 'f0000000-0000-4000-8000-000000000001';

type Fate = 'erase' | 'held' | 'leave' | 'refuse';

const TIMED_OUT = { code: '57014', message: 'canceling statement due to statement timeout' };

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  plan: [] as Array<{ org_id: string; fate: string }>,
  /** a code the database's erasure answers with instead of erasing */
  eraseRefusal: null as string | null,
  revoked: [] as Array<{ platform: string; access: string }>,
  /** the tokens of the consents to export that Google was asked to end */
  exportsEnded: [] as string[],
  troubles: [] as Array<{ where: string; line: string; tags: unknown }>,
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/publishing/sign-in', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/publishing/sign-in')>()),
  revokeGrant: async (platform: string, tokens: { access: string }) => {
    state.revoked.push({ platform, access: tokens.access });
  },
}));
vi.mock('@/lib/google-portability', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/google-portability')>()),
  revokePortabilityGrant: async (token: string) => {
    state.exportsEnded.push(token);
    return { ok: true, value: undefined };
  },
}));
vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (where: string, line: string, _level: string, tags: unknown) => {
    state.troubles.push({ where, line, tags });
  },
}));

const { eraseAccount, planErasure } = await import('./erasure');

const sorted = (ids: readonly string[]): string[] => [...ids].sort();
const rows = (table: string): Row[] => state.db.tables[table] ?? [];
const idsIn = (table: string, org: string): string[] => rows(table).filter((row) => row.org_id === org).map((row) => String(row.id));

/** The consents to export kept in an organization, by their channels. */
const exportsIn = (org: string): string[] => rows('portability_grants').filter((row) => row.org_id === org).map((row) => String(row.channel_id));

/** What 0038 refuses an erasure for while it is still there: an Instagram account goes with its Page, by cascade. */
function stillConnected(orgs: readonly string[]): boolean {
  const accounts = rows('publishing_accounts');
  const present = new Set(accounts.map((row) => row.id));
  return (
    accounts.some((row) => orgs.includes(String(row.org_id)) && (row.parent_id === null || present.has(row.parent_id))) ||
    rows('engine_connections').some((row) => orgs.includes(String(row.org_id))) ||
    rows('managed_servers').some((row) => orgs.includes(String(row.org_id)) && row.status !== 'retired') ||
    rows('clips').some((row) => orgs.includes(String(row.org_id)) && (row.storage_path !== null || row.thumb_storage_path !== null)) ||
    rows('portability_grants').some((row) => orgs.includes(String(row.org_id)) || row.granted_by === ACCOUNT)
  );
}

/**
 * A row of 0038's plan: its organization's name, what one it erases still holds outside the database, and of one it
 * leaves the account's own consents to export.
 */
function plannedRow({ org_id, fate }: { org_id: string; fate: string }): Row {
  const of = (table: string): Row[] => rows(table).filter((row) => row.org_id === org_id);
  const files = of('clips').flatMap((row) => [row.storage_path, row.thumb_storage_path]).filter((path) => path !== null);
  const holds = {
    publishing: of('publishing_accounts').filter((row) => row.parent_id === null).length,
    engines: of('engine_connections').length,
    clip_files: files.length,
    servers: of('managed_servers').filter((row) => row.status !== 'retired').length,
    export_grants: of('portability_grants').length,
  };
  const own = fate === 'leave' ? of('portability_grants').filter((row) => row.granted_by === ACCOUNT).length : null;
  const unheld = { publishing: null, engines: null, clip_files: null, servers: null, export_grants: own };
  return { org_id, name: String(rows('organizations').find((row) => row.id === org_id)?.name ?? ''), fate, ...(fate === 'erase' ? holds : unheld) };
}

/** 0038's two functions, as the server sees them through PostgREST. */
function playTheDatabase(): void {
  state.db.functions.erasure_plan = (args) => ({ data: args.p_account === ACCOUNT ? state.plan.map(plannedRow) : [], error: null });
  state.db.functions.erase_account = (args) => {
    if (state.eraseRefusal) return { data: null, error: { code: state.eraseRefusal, message: 'refused' } };
    const erase = state.plan.filter((row) => row.fate === 'erase').map((row) => row.org_id);
    if (state.plan.some((row) => row.fate === 'refuse')) return { data: null, error: { code: '55006', message: 'last owner' } };
    if (state.plan.some((row) => row.fate === 'held')) return { data: null, error: { code: '23001', message: 'kept for good' } };
    if (JSON.stringify(sorted(args.p_erase as string[])) !== JSON.stringify(sorted(erase))) {
      return { data: null, error: { code: '22023', message: 'not the plan' } };
    }
    if (stillConnected(erase)) return { data: null, error: { code: '55000', message: 'let these go first' } };
    const left = state.plan.filter((row) => row.fate === 'leave').map((row) => row.org_id);
    state.plan = [];
    return { data: { erased: erase, left }, error: null };
  };
}

const account = (overrides: Row): Row => ({ platform: 'youtube', parent_id: null, name: 'Account', token_ciphertext: 'sealed(access)', refresh_ciphertext: null, ...overrides });

const consent = (org_id: string, channel_id: string, granted_by: string): Row => ({
  id: `consent-${channel_id}`,
  org_id,
  channel_id,
  granted_by,
  token_ciphertext: `sealed(access-${channel_id})`,
  refresh_ciphertext: `sealed(refresh-${channel_id})`,
});

function seed(): void {
  state.plan = [
    { org_id: HERS, fate: 'erase' },
    { org_id: SHARED, fate: 'leave' },
  ];
  state.db.tables.profiles = [{ user_id: ACCOUNT, email: ADDRESS, org_id: HERS }];
  state.db.tables.organizations = [
    { id: HERS, name: 'Nora Shop' },
    { id: SHARED, name: 'Partners' },
  ];
  state.db.tables.publishing_accounts = [
    account({ id: CHANNEL, org_id: HERS, name: 'Nora on YouTube', token_ciphertext: 'sealed(channel-access)', refresh_ciphertext: 'sealed(channel-refresh)' }),
    account({ id: PAGE, org_id: HERS, platform: 'facebook', name: 'Nora Shop Page', token_ciphertext: 'sealed(page-access)' }),
    account({ id: INSTAGRAM, org_id: HERS, platform: 'instagram', parent_id: PAGE, name: 'nora.shop' }),
    account({ id: THEIR_CHANNEL, org_id: SHARED, name: 'Partners on YouTube', token_ciphertext: 'sealed(their-access)' }),
  ];
  state.db.tables.engine_connections = [
    { id: ENGINE, org_id: HERS, engine: 'n8n' },
    { id: THEIR_ENGINE, org_id: SHARED, engine: 'n8n' },
  ];
  state.db.tables.clips = [{ id: CLIP, org_id: HERS, storage_path: 'nora/clip-1.mp4', thumb_storage_path: 'nora/clip-1.jpg' }];
  state.db.tables.portability_grants = [
    consent(HERS, HER_EXPORT, ACCOUNT),
    consent(SHARED, HER_EXPORT_THERE, ACCOUNT),
    consent(SHARED, THEIR_EXPORT, PARTNER),
  ];
  state.db.tables.managed_servers = [{ id: 'e0000000-0000-4000-8000-000000000001', org_id: HERS, status: 'retired' }];
  for (const key of ['clips/nora/clip-1.mp4', 'clips/nora/clip-1.jpg', 'clips/partners/clip-9.mp4']) {
    state.db.objects[key] = { bytes: new Uint8Array([1]), contentType: 'video/mp4' };
  }
  state.db.auth['admin.getUserById'] = { data: { user: { id: ACCOUNT, email: ADDRESS } }, error: null };
}

/** The console's three levels, heard while a test runs. */
const consoleSpies: MockInstance[] = [];
/** Every line the console was handed while the test ran. */
const logged = (): string[] => consoleSpies.flatMap((spy) => spy.mock.calls.map((call) => call.map(String).join(' ')));

beforeEach(() => {
  state.db = fakeDatabase();
  state.eraseRefusal = null;
  state.revoked = [];
  state.exportsEnded = [];
  state.troubles = [];
  playTheDatabase();
  seed();
  consoleSpies.length = 0;
  for (const method of ['info', 'warn', 'error'] as const) consoleSpies.push(vi.spyOn(console, method).mockImplementation(() => undefined));
});

afterEach(() => {
  expect(logged().filter((line) => line.includes(ADDRESS))).toEqual([]);
  vi.restoreAllMocks();
});

describe('planErasure', () => {
  it('finds the account by its id and says what becomes of each organization, and what one it erases still holds', async () => {
    expect(await planErasure(ACCOUNT)).toEqual({
      account: { id: ACCOUNT, email: ADDRESS },
      organizations: [
        { id: HERS, name: 'Nora Shop', fate: 'erase', connected: { exportGrants: 1, publishing: 2, engines: 1, clipFiles: 2, servers: 0 } },
        { id: SHARED, name: 'Partners', fate: 'leave', connected: { exportGrants: 1 } },
      ],
    });
  });

  it('asks the database once, however many organizations the account has', async () => {
    state.plan = Array.from({ length: 50 }, (_, n) => ({ org_id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, fate: 'erase' }));

    const plan = await planErasure(ACCOUNT);

    expect('organizations' in plan ? plan.organizations : []).toHaveLength(50);
    expect(state.db.calls.map((call) => call.fn)).toEqual(['auth.admin.getUserById', 'erasure_plan']);
    expect(state.db.queries).toEqual([]);
  });

  it('finds the account by its address, in any case and with spaces around it, through the profile it signed up with', async () => {
    expect(await planErasure(`  ${ADDRESS.toUpperCase()} `)).toMatchObject({ account: { id: ACCOUNT, email: ADDRESS } });
    expect(authCalls(state.db, 'admin.getUserById').map((call) => call.args)).toEqual([{ uid: ACCOUNT }]);
  });

  it('counts a server that is not retired, which the erasure waits for', async () => {
    rows('managed_servers').push({ id: 'e0000000-0000-4000-8000-000000000002', org_id: HERS, status: 'ready' });

    expect(await planErasure(ACCOUNT)).toMatchObject({ organizations: [{ id: HERS, connected: { servers: 1 } }, { id: SHARED }] });
  });

  it('answers no account for an id Auth does not know, for an address no profile has, and for words that are neither', async () => {
    state.db.auth['admin.getUserById'] = { data: { user: null }, error: { message: 'User not found', code: 'user_not_found', status: 404 } };
    expect(await planErasure(ACCOUNT)).toEqual({ unplanned: 'no-account' });
    expect(await planErasure('omar@shop.example.com')).toEqual({ unplanned: 'no-account' });
    expect(await planErasure('nora')).toEqual({ unplanned: 'no-account' });
    expect(authCalls(state.db, 'admin.getUserById')).toHaveLength(1);
  });

  it('answers two accounts for an address two profiles share, so the account is named by its id', async () => {
    rows('profiles').push({ user_id: 'a2222222-2222-4222-8222-222222222222', email: ADDRESS, org_id: SHARED });

    expect(await planErasure(ADDRESS)).toEqual({ unplanned: 'two-accounts' });
  });

  it('answers unread when Auth, a profile or the plan cannot be read, and when the plan leaves out what one it erases holds', async () => {
    state.db.auth['admin.getUserById'] = { data: { user: null }, error: { message: 'Service unavailable', status: 503 } };
    expect(await planErasure(ACCOUNT)).toEqual({ unplanned: 'unread' });
    seed();

    state.db.failures['profiles:select'] = TIMED_OUT;
    expect(await planErasure(ADDRESS)).toEqual({ unplanned: 'unread' });
    delete state.db.failures['profiles:select'];

    const hers = plannedRow({ org_id: HERS, fate: 'erase' });
    for (const row of [{ ...hers, fate: 'burn' }, { ...hers, servers: null }, { ...hers, export_grants: null }]) {
      state.db.functions.erasure_plan = () => ({ data: [row], error: null });
      expect(await planErasure(ACCOUNT)).toEqual({ unplanned: 'unread' });
    }
    state.db.functions.erasure_plan = () => ({ data: null, error: TIMED_OUT });
    expect(await planErasure(ACCOUNT)).toEqual({ unplanned: 'unread' });
    expect(logged().filter((line) => line.startsWith(`[erasure] planning account ${ACCOUNT}: `))).toHaveLength(4);
  });
});

describe('eraseAccount', () => {
  const order = { account: ACCOUNT, erase: [HERS], by: BY };

  it('lets go of what lives outside the database, then erases its rows, then the account itself', async () => {
    const erasure = await eraseAccount(order);

    expect(erasure).toMatchObject({ kind: 'erased', erased: 1, left: 1 });
    expect(sorted(idsIn('publishing_accounts', HERS))).toEqual([INSTAGRAM]);
    expect(idsIn('publishing_accounts', SHARED)).toEqual([THEIR_CHANNEL]);
    expect(state.revoked).toEqual([{ platform: 'youtube', access: 'channel-access' }]);
    expect(idsIn('engine_connections', HERS)).toEqual([]);
    expect(idsIn('engine_connections', SHARED)).toEqual([THEIR_ENGINE]);
    expect(Object.keys(state.db.objects)).toEqual(['clips/partners/clip-9.mp4']);
    expect(authCalls(state.db, 'admin.deleteUser').map((call) => call.args)).toEqual([{ id: ACCOUNT, shouldSoftDelete: false }]);
    const asked = state.db.calls.filter((call) => call.fn === 'erase_account').map((call) => call.args);
    expect(asked).toEqual([{ p_account: ACCOUNT, p_erase: [HERS] }]);
  });

  it('ends every consent to export from Google in what it erases, and the account’s own wherever it was given, and leaves another person’s', async () => {
    const elsewhere = '33333333-3333-4333-8333-333333333333';
    const herExportElsewhere = `UC${'e'.repeat(22)}`;
    // Given in an organization she has left since, so no plan names it; and one a member who left gave in hers.
    const leftInHers = `UC${'l'.repeat(22)}`;
    rows('portability_grants').push(consent(elsewhere, herExportElsewhere, ACCOUNT), consent(HERS, leftInHers, PARTNER));

    expect(await eraseAccount(order)).toMatchObject({ kind: 'erased' });

    expect(sorted(state.exportsEnded)).toEqual(sorted([HER_EXPORT, HER_EXPORT_THERE, herExportElsewhere, leftInHers].map((channel) => `refresh-${channel}`)));
    expect(exportsIn(HERS)).toEqual([]);
    expect(exportsIn(elsewhere)).toEqual([]);
    expect(exportsIn(SHARED)).toEqual([THEIR_EXPORT]);
  });

  it('scopes every query of an organization to it, and touches nothing of an organization it leaves but the account’s own consents', async () => {
    await eraseAccount(order);

    const scoped = state.db.queries.filter((query) => query.table !== 'organizations' && query.table !== 'profiles');
    const [consents, others] = [scoped.filter((query) => query.table === 'portability_grants'), scoped.filter((query) => query.table !== 'portability_grants')];
    for (const query of others) expect(query.filters).toContainEqual(['org_id', 'eq', HERS]);
    for (const query of consents.filter(({ op }) => op === 'select')) {
      expect([['org_id', 'in', [HERS]], ['granted_by', 'eq', ACCOUNT]].some((filter) => query.filters.some((one) => JSON.stringify(one) === JSON.stringify(filter)))).toBe(true);
    }
    expect(consents.filter(({ op }) => op === 'delete').map((query) => query.filters)).toEqual(
      expect.arrayContaining([
        [['org_id', 'eq', HERS], ['channel_id', 'eq', HER_EXPORT]],
        [['org_id', 'eq', SHARED], ['channel_id', 'eq', HER_EXPORT_THERE]],
      ]),
    );
  });

  it('logs each step with its job and the account, and answers the job', async () => {
    const erasure = await eraseAccount(order);

    const lines = logged().filter((line) => line.startsWith('[erasure]'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toContain(`${erasure.job} account ${ACCOUNT}`);
  });

  it('names the administrator who asked on the run’s first line', async () => {
    const erasure = await eraseAccount(order);

    expect(logged().filter((line) => line.startsWith('[erasure]'))[0]).toBe(`[erasure] ${erasure.job} account ${ACCOUNT}: asked by administrator ${BY}`);
  });

  it('names its job and the account on every line of a run that fails, the failed read’s own line too', async () => {
    state.db.failures['clips:select'] = TIMED_OUT;
    const undeleted = await eraseAccount(order);
    delete state.db.failures['clips:select'];
    state.db.functions.erasure_plan = () => ({ data: null, error: TIMED_OUT });
    const unread = await eraseAccount(order);

    const ofRun = (job: string): string => `[erasure] ${job} account ${ACCOUNT}: `;
    const lines = logged().filter((line) => line.startsWith('[erasure]'));
    expect(lines.filter((line) => line.includes(TIMED_OUT.message))).toHaveLength(2);
    for (const line of lines) expect([ofRun(undeleted.job), ofRun(unread.job)].some((run) => line.startsWith(run))).toBe(true);
  });

  it.each<[string, Fate, string]>([
    ['the account is the last owner of an organization others use', 'refuse', 'refused'],
    ['an organization of theirs alone keeps records kept for good', 'held', 'held'],
  ])('stops before anything is let go of when %s', async (_case, fate, why) => {
    state.plan.push({ org_id: '33333333-3333-4333-8333-333333333333', fate });

    expect(await eraseAccount(order)).toMatchObject({ kind: 'stopped', why });
    expectNothingLetGo();
  });

  it('stops before anything is let go of when the plan is not the one confirmed', async () => {
    expect(await eraseAccount({ ...order, erase: [] })).toMatchObject({ kind: 'stopped', why: 'changed' });
    expect(await eraseAccount({ ...order, erase: [HERS, SHARED] })).toMatchObject({ kind: 'stopped', why: 'changed' });
    expect(await eraseAccount({ ...order, erase: [HERS, HERS] })).toMatchObject({ kind: 'stopped', why: 'changed' });
    expectNothingLetGo();
  });

  it('asks nothing of anyone for an account, an organization or an administrator that is not an id', async () => {
    expect(await eraseAccount({ ...order, account: 'not-an-account' })).toMatchObject({ kind: 'stopped', why: 'changed' });
    expect(await eraseAccount({ ...order, erase: ['not-an-organization'] })).toMatchObject({ kind: 'stopped', why: 'changed' });
    expect(await eraseAccount({ ...order, by: 'not-an-administrator' })).toMatchObject({ kind: 'stopped', why: 'changed' });

    expect(state.db.calls).toEqual([]);
    expect(state.db.queries).toEqual([]);
  });

  it('deletes more clip files than one read answers with', async () => {
    state.db.maxRows = 1000;
    state.db.tables.clips = Array.from({ length: 1001 }, (_, n) => ({
      id: `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      org_id: HERS,
      storage_path: `nora/clip-${n}.mp4`,
      thumb_storage_path: null,
    }));
    state.db.objects = {};
    for (const clip of rows('clips')) state.db.objects[`clips/${String(clip.storage_path)}`] = { bytes: new Uint8Array([1]), contentType: 'video/mp4' };

    expect(await eraseAccount(order)).toMatchObject({ kind: 'erased' });
    expect(state.db.objects).toEqual({});
  });

  it('stops at the plan, before anything is let go of, when the plan cannot be read', async () => {
    state.db.functions.erasure_plan = () => ({ data: null, error: TIMED_OUT });
    expect(await eraseAccount(order)).toMatchObject({ kind: 'failed', step: 'plan' });
    expectNothingLetGo();
  });

  it('stops before anything is let go of while an organization to erase has a server that is not retired', async () => {
    rows('managed_servers').push({ id: 'e0000000-0000-4000-8000-000000000002', org_id: HERS, status: 'ready' });

    expect(await eraseAccount(order)).toMatchObject({ kind: 'stopped', why: 'servers' });
    expectNothingLetGo();
  });

  it.each([
    ['exports', 'portability_grants:select'],
    ['exports', 'portability_grants:delete'],
    ['publishing', 'publishing_accounts:select'],
    ['publishing', 'publishing_accounts:delete'],
    ['engines', 'engine_connections:select'],
    ['engines', 'engine_connections:delete'],
    ['clip-files', 'clips:select'],
    ['clip-files', 'storage:remove'],
    ['clip-files', 'clips:update'],
  ])('stops at the %s step when %s fails, tells the tracker, and finishes when it is run again', async (step, failure) => {
    state.db.failures[failure] = { code: '08006', message: 'connection failure' };

    expect(await eraseAccount(order)).toMatchObject({ kind: 'failed', step });
    expect(state.db.calls.filter((call) => call.fn === 'erase_account')).toEqual([]);
    expect(authCalls(state.db, 'admin.deleteUser')).toEqual([]);
    expect(state.troubles).toEqual([expect.objectContaining({ where: 'account.erasure', tags: { step } })]);

    delete state.db.failures[failure];
    expect(await eraseAccount(order)).toMatchObject({ kind: 'erased' });
    expect(authCalls(state.db, 'admin.deleteUser')).toHaveLength(1);
  });

  it.each<[string, string, Record<string, unknown>]>([
    ['last owner', '55006', { kind: 'stopped', why: 'refused' }],
    ['kept for good', '23001', { kind: 'stopped', why: 'held' }],
    ['not the plan', '22023', { kind: 'stopped', why: 'changed' }],
    ['connected again', '55000', { kind: 'failed', step: 'database' }],
    ['timed out', '57014', { kind: 'failed', step: 'database' }],
  ])('answers the database’s refusal (%s) and leaves the account', async (_case, code, outcome) => {
    state.eraseRefusal = code;

    expect(await eraseAccount(order)).toMatchObject(outcome);
    expect(authCalls(state.db, 'admin.deleteUser')).toEqual([]);
  });

  it('keeps the account when the database answers something that is not an erasure', async () => {
    state.db.functions.erase_account = () => ({ data: { erased: 'all' }, error: null });

    expect(await eraseAccount(order)).toMatchObject({ kind: 'failed', step: 'database' });
    expect(authCalls(state.db, 'admin.deleteUser')).toEqual([]);
  });

  it('counts an account Auth no longer has as deleted, and finishes an account whose deletion failed when it is run again', async () => {
    state.db.auth['admin.deleteUser'] = { data: { user: null }, error: { message: 'Service unavailable', status: 503 } };
    expect(await eraseAccount(order)).toMatchObject({ kind: 'failed', step: 'account' });

    // The database's rows are gone now, so the plan is empty and the next run goes straight to the account.
    state.db.auth['admin.deleteUser'] = { data: { user: null }, error: { message: 'User not found', code: 'user_not_found', status: 404 } };
    expect(await eraseAccount({ ...order, erase: [] })).toMatchObject({ kind: 'erased', erased: 0, left: 0 });
  });

  it('lets go of each thing once and erases once when two erasures of the account run at the same time', async () => {
    const both = await Promise.all([eraseAccount(order), eraseAccount(order)]);

    expect(both.map((erasure) => erasure.kind).sort()).toEqual(['erased', 'stopped']);
    expect(state.revoked).toHaveLength(1);
    expect(sorted(state.exportsEnded)).toEqual(sorted([HER_EXPORT, HER_EXPORT_THERE].map((channel) => `refresh-${channel}`)));
    expect(authCalls(state.db, 'admin.deleteUser')).toHaveLength(1);
    expect(new Set(both.map((erasure) => erasure.job)).size).toBe(2);
  });
});

function expectNothingLetGo(): void {
  expect(idsIn('publishing_accounts', HERS)).toHaveLength(3);
  expect(idsIn('engine_connections', HERS)).toEqual([ENGINE]);
  expect(Object.keys(state.db.objects)).toHaveLength(3);
  expect(state.revoked).toEqual([]);
  expect(state.exportsEnded).toEqual([]);
  expect(state.db.calls.filter((call) => call.fn === 'erase_account')).toEqual([]);
  expect(authCalls(state.db, 'admin.deleteUser')).toEqual([]);
}

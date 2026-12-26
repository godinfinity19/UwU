import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The review of a drain at its seam (ADR-201): what a platform administrator is shown of a server whose handover waits
 * for them, and their word that lets it go on. What is promised: only what they need to find a post is read, and only
 * within its own organisation; a server they have spoken for is not shown again; and their word lets go of the posts
 * they were shown and of no other.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { endReview, reviewsWaiting } = await import('./review');

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const ADMIN = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f11';
const SECOND = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f12';
const TICKET = 'a0000000-0000-4000-8000-000000000001';
const connectionOf = (server: string): string => `c${server.slice(1)}`;
const at = (time: string): string => `2026-12-21T${time}.000Z`;

const add = (table: string, ...rows: Row[]): void => {
  state.db.tables[table] = [...(state.db.tables[table] ?? []), ...rows];
};

/** A server whose drain left `unknown` effects nobody knows, waiting for a person since 20:00. */
function waiting(server: string, unknown: number, overrides: Row = {}): void {
  const row: Row = { server_id: server, org_id: ORG, stage: 'needs_review_draining', revision: 3, generation: 2, moved_at: at('20:00:00'), ...overrides };
  add('ops_allocations', row);
  add('managed_servers', { id: server, org_id: row.org_id, connection_id: connectionOf(server), status: 'ready' });
  add('ops_reports', { server_id: server, org_id: row.org_id, revision: Number(row.revision) - 1, fact: 'drained', unknown_effects: unknown, export: 'missing', reviewed_by: null });
}

/** A post's lease, opened at 13:00 and left unknown five minutes later. */
function left(id: string, overrides: Row = {}): void {
  add('ops_starts', { id, server_id: SERVER, org_id: ORG, kind: 'publication', opened_at: at('13:00:00'), expires_at: at('13:15:00'), unknown_at: at('13:05:00'), ...overrides });
}

/** A clip's publication whose send failed at 13:04, on the server's own engine. */
function post(id: string, overrides: Row = {}): void {
  add('publications', { id, org_id: ORG, account_id: 'account-1', run_id: 'run-1', clip_number: 3, status: 'failed', caption: 'words', updated_at: at('13:04:00'), ...overrides });
}

beforeEach(() => {
  state.db = fakeDatabase();
  state.troubles = [];
  vi.stubEnv('OPS_START_FENCE', '1');
  add('organizations', { id: ORG, name: 'Nora Shop' }, { id: OTHER_ORG, name: 'Others' });
  add('publishing_accounts', { id: 'account-1', org_id: ORG, platform: 'facebook', name: 'Nora Shop', handle: null, token_ciphertext: 'sealed' });
  add('workflow_runs', { id: 'run-1', org_id: ORG, connection_id: connectionOf(SERVER) }, { id: 'run-other', org_id: ORG, connection_id: 'another-engine' });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the handovers a person is shown', () => {
  it('names the organisation, the server, and the post to look for', async () => {
    waiting(SERVER, 1);
    left(TICKET);
    post('pub-1');
    expect(await reviewsWaiting()).toEqual([
      {
        serverId: SERVER,
        orgId: ORG,
        revision: 3,
        organization: 'Nora Shop',
        since: at('20:00:00'),
        starts: [TICKET],
        posts: [{ platform: 'facebook', account: 'Nora Shop', clip: 3, at: at('13:04:00') }],
        silent: false,
      },
    ]);
  });

  it('shows nothing while no server waits, and asks nothing with the fence off', async () => {
    waiting(SERVER, 1, { stage: 'draining' });
    expect(await reviewsWaiting()).toEqual([]);
    vi.stubEnv('OPS_START_FENCE', '');
    state.db.queries.length = 0;
    expect(await reviewsWaiting()).toEqual([]);
    expect(state.db.queries).toEqual([]);
  });

  it('leaves out a server a person has already spoken for, and shows one that came back since', async () => {
    waiting(SERVER, 1);
    add('ops_reports', { server_id: SERVER, org_id: ORG, revision: 3, fact: 'reviewed', unknown_effects: null, export: null, reviewed_by: ADMIN });
    expect(await reviewsWaiting()).toEqual([]);
    // drained again and sent back: the same server, two revisions on
    state.db.tables.ops_allocations = [];
    waiting(SERVER, 1, { revision: 5 });
    expect(await reviewsWaiting()).toMatchObject([{ serverId: SERVER, revision: 5 }]);
  });

  it('says when the engine never said it was quiet: the drain counted more than the starts it left', async () => {
    waiting(SERVER, 2);
    left(TICKET);
    waiting(SECOND, 1);
    expect(await reviewsWaiting()).toMatchObject([
      { serverId: SERVER, silent: true, starts: [TICKET] },
      { serverId: SECOND, silent: true, starts: [], posts: [] },
    ]);
  });

  it('counts a run left beside a silent engine, and never offers it to be let go of', async () => {
    waiting(SERVER, 2);
    left('a0000000-0000-4000-8000-000000000002', { kind: 'run' });
    expect(await reviewsWaiting()).toMatchObject([{ silent: true, starts: [] }]);
    add('ops_reports', { server_id: SECOND, org_id: ORG, revision: 2, fact: 'drained', unknown_effects: 1, export: 'missing', reviewed_by: null });
    add('ops_allocations', { server_id: SECOND, org_id: ORG, stage: 'needs_review_draining', revision: 3, generation: 2, moved_at: at('21:00:00') });
    left('a0000000-0000-4000-8000-000000000003', { server_id: SECOND, kind: 'run' });
    expect(await reviewsWaiting()).toMatchObject([{ silent: true }, { serverId: SECOND, silent: false, starts: [] }]);
  });

  it('looks for a post only on this server’s engine, in its organisation, within its lease, and only unfinished', async () => {
    waiting(SERVER, 1);
    left(TICKET);
    post('on-another-engine', { run_id: 'run-other' });
    post('of-another-organisation', { org_id: OTHER_ORG });
    post('before-the-lease', { updated_at: at('12:59:59') });
    post('after-the-lease', { updated_at: at('13:05:01') });
    post('published', { status: 'published' });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [] }]);
    post('cut-off', { status: 'uploading', clip_number: 7 });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [{ clip: 7 }] }]);
  });

  it('shows a post the minute has ended since as cut off half way, at the time it was left (W-90)', async () => {
    waiting(SERVER, 1);
    left(TICKET);
    // left at 13:04, and ended once an hour had passed: the row was last touched long after its lease
    post('ended-since', { error: 'pub.err.cutOff', updated_at: at('14:04:30') });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [{ platform: 'facebook', account: 'Nora Shop', clip: 3, at: at('13:04:30') }] }]);
  });

  it('shows it once, and no later than its lease ended, however late the minute came to it', async () => {
    waiting(SERVER, 2);
    left(TICKET);
    // a second lease, open while the row was ended: both looks find the row
    left('a0000000-0000-4000-8000-000000000002', { opened_at: at('17:00:00'), unknown_at: at('17:10:00') });
    post('ended-late', { error: 'pub.err.cutOff', updated_at: at('17:05:00') });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [{ at: at('13:05:00') }] }]);
  });

  it('takes it to have been left under the last lease open by then', async () => {
    waiting(SERVER, 2);
    left(TICKET);
    left('a0000000-0000-4000-8000-000000000002', { opened_at: at('15:00:00'), unknown_at: at('15:05:00') });
    post('of-the-second', { error: 'pub.err.cutOff', updated_at: at('16:04:30') });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [{ at: at('15:04:30') }] }]);
  });

  it('looks for none cut off before any of these leases, and for no other failure of that hour', async () => {
    waiting(SERVER, 1);
    left(TICKET);
    post('left-before', { error: 'pub.err.cutOff', updated_at: at('13:59:59') });
    post('failed-later', { error: 'pub.err.unreachable', updated_at: at('14:04:30') });
    post('of-another-organisation', { error: 'pub.err.cutOff', updated_at: at('14:04:30'), org_id: OTHER_ORG });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [] }]);
  });

  it('looks within each lease, not between two of them', async () => {
    waiting(SERVER, 2);
    left(TICKET);
    left('a0000000-0000-4000-8000-000000000002', { opened_at: at('15:00:00'), unknown_at: at('15:05:00') });
    post('between', { updated_at: at('14:00:00') });
    post('second', { updated_at: at('15:04:00'), clip_number: 8 });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [{ clip: 8 }] }]);
  });

  it('looks up to the lease’s own end for a post whose lease nobody closed', async () => {
    waiting(SERVER, 1);
    left(TICKET, { unknown_at: null });
    post('late', { updated_at: at('13:14:00') });
    expect(await reviewsWaiting()).toMatchObject([{ posts: [{ at: at('13:14:00') }] }]);
  });

  it('reads no caption and no token, and what it reads of an organisation it reads by its id', async () => {
    waiting(SERVER, 1);
    left(TICKET);
    post('pub-1');
    await reviewsWaiting();
    const shown = JSON.stringify(await reviewsWaiting());
    expect(shown).not.toContain('words');
    expect(shown).not.toContain('sealed');
    for (const table of ['publications', 'workflow_runs', 'publishing_accounts']) {
      const reads = state.db.queries.filter((query) => query.table === table);
      expect(reads.length, table).toBeGreaterThan(0);
      for (const read of reads) expect(read.filters, table).toContainEqual(['org_id', 'eq', ORG]);
    }
  });

  it('shows the longest waiting first, twenty at most', async () => {
    for (let n = 0; n < 22; n += 1) waiting(`6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f${n + 10}`, 1, { moved_at: at(`${String(23 - n).padStart(2, '0')}:00:00`) });
    const shown = await reviewsWaiting();
    if ('ok' in shown) throw new Error('a failure');
    expect(shown).toHaveLength(20);
    expect(shown[0]?.since).toBe(at('02:00:00'));
  });

  it('answers a failure when anything it needs cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const table of ['ops_allocations', 'ops_reports', 'ops_starts', 'managed_servers', 'organizations', 'publications', 'workflow_runs', 'publishing_accounts']) {
      state.db = fakeDatabase();
      add('organizations', { id: ORG, name: 'Nora Shop' });
      add('workflow_runs', { id: 'run-1', org_id: ORG, connection_id: connectionOf(SERVER) });
      waiting(SERVER, 1);
      left(TICKET);
      post('pub-1');
      state.db.failures[table] = { code: '57014', message: 'timeout' };
      expect(await reviewsWaiting(), table).toMatchObject({ ok: false });
    }
  });
});

describe('the word that ends a review', () => {
  const word = { serverId: SERVER, orgId: ORG, revision: 3, starts: [TICKET], by: ADMIN };

  it('is said once through the journal’s door, with who said it and the posts they were shown', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    state.db.functions.ops_review = () => ({ data: 'written', error: null });
    expect(await endReview(word)).toBe('written');
    expect(state.db.calls).toEqual([
      {
        client: 'admin',
        fn: 'ops_review',
        args: { p_server: SERVER, p_org: ORG, p_seen: 3, p_by: ADMIN, p_starts: [TICKET] },
        headers: { 'x-uwu-idempotent': 'yes' },
      },
    ]);
    expect(log.mock.calls.flat().join(' ')).toBe(`[ops] ${ADMIN} ended the review of server ${SERVER} at revision 3 (posts looked at: 1)`);
    expect(state.troubles).toEqual([]);
  });

  it('answers stale for a server that moved on since it was shown', async () => {
    state.db.functions.ops_review = () => ({ data: 'stale', error: null });
    expect(await endReview(word)).toBe('stale');
    expect(state.troubles).toEqual([]);
  });

  it('answers nothing, and tells it, when the journal refused, failed or said a word it does not know', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const answer of [
      { data: null, error: { code: '22023', message: 'no drain waits for a person' } },
      { data: 'unadopted', error: null },
      { data: 'moved', error: null },
    ]) {
      state.troubles = [];
      state.db.functions.ops_review = () => answer;
      expect(await endReview(word)).toBeNull();
      expect(state.troubles).toMatchObject([['ops.handover', expect.stringContaining(SERVER), 'error', { step: 'reviewed' }]]);
    }
  });
});

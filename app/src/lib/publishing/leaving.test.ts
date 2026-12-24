import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * What a removal takes with it (W-170), at `leavingWithAccount` and `leavingWithConnection`: the publications waiting
 * here for their time, which it cancels, and the Reels Facebook holds for later, which Facebook still publishes. An
 * in-memory Supabase holds the rows; another organisation's stand beside this one's, and rows on their way or ended
 * are not counted, since a removal does not stop them.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const PAGE = 'a0000000-0000-4000-8000-000000000001';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';
const CONNECTION = 'e0000000-0000-4000-8000-000000000001';
const OTHER_CONNECTION = 'e0000000-0000-4000-8000-000000000002';
const RUN = 'c0000000-0000-4000-8000-000000000001';
const OTHER_RUN = 'c0000000-0000-4000-8000-000000000002';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { leavingWithAccount, leavingWithConnection } = await import('./leaving');

let next = 0;
const publication = (overrides: Row): Row => {
  next += 1;
  return {
    id: `b0000000-0000-4000-8000-${String(next).padStart(12, '0')}`,
    org_id: ORG,
    account_id: PAGE,
    run_id: RUN,
    clip_number: next,
    status: 'scheduled',
    external_id: null,
    container_id: null,
    permalink: null,
    caption: '',
    options: {},
    error: null,
    scheduled_for: '2026-12-11T09:00:00.000Z',
    created_at: '2026-12-10T09:00:00.000Z',
    updated_at: '2026-12-10T09:00:00.000Z',
    ...overrides,
  };
};

beforeEach(() => {
  next = 0;
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [
    { id: PAGE, org_id: ORG, platform: 'facebook' },
    { id: INSTAGRAM, org_id: ORG, platform: 'instagram', parent_id: null },
  ];
  state.db.tables.workflow_runs = [
    { id: RUN, org_id: ORG, connection_id: CONNECTION },
    { id: OTHER_RUN, org_id: ORG, connection_id: OTHER_CONNECTION },
  ];
  state.db.tables.publications = [
    // two Reels Facebook holds for later
    publication({ external_id: '1001' }),
    publication({ external_id: '1002', run_id: OTHER_RUN }),
    // a Reel Meta was never handed holds nothing there
    publication({ external_id: null }),
    // a Page story waits here: neither API schedules a story
    publication({ options: { story: { shareToReels: false } } }),
    // Instagram's Reels wait here
    publication({ account_id: INSTAGRAM }),
    publication({ account_id: INSTAGRAM, run_id: OTHER_RUN }),
    // on their way or ended: a removal does not stop them
    publication({ account_id: INSTAGRAM, status: 'processing', container_id: '17800' }),
    publication({ status: 'published', external_id: '1003' }),
    // another organisation's
    publication({ org_id: OTHER_ORG, account_id: INSTAGRAM }),
  ];
});

describe('leavingWithAccount', () => {
  it('counts the Instagram account that publishes through a Page with the Page: it is disconnected with it', async () => {
    const linked = state.db.tables.publishing_accounts?.find((row) => row.id === INSTAGRAM);
    if (linked) linked.parent_id = PAGE;
    expect(await leavingWithAccount(ORG, PAGE)).toEqual({ cancelled: 4, atPlatform: 2 });
  });

  it('counts what a Page takes with it: what waits here is cancelled, and Facebook still publishes the Reels it holds', async () => {
    expect(await leavingWithAccount(ORG, PAGE)).toEqual({ cancelled: 2, atPlatform: 2 });
  });

  it('counts what an Instagram account takes with it, and nothing of another organisation’s', async () => {
    expect(await leavingWithAccount(ORG, INSTAGRAM)).toEqual({ cancelled: 2, atPlatform: 0 });
  });

  it('says nothing could be counted when the publications could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures.publications = { code: '503', message: 'database is away' };
    expect(await leavingWithAccount(ORG, PAGE)).toMatchObject({ ok: false });
  });
});

describe('leavingWithConnection', () => {
  it('counts only what waits on the connection’s own runs', async () => {
    expect(await leavingWithConnection(ORG, CONNECTION)).toEqual({ cancelled: 3, atPlatform: 1 });
    expect(await leavingWithConnection(ORG, OTHER_CONNECTION)).toEqual({ cancelled: 1, atPlatform: 1 });
  });
});

describe('a channel Google also hands the videos of over (ADR-215)', () => {
  const CHANNEL = `UC${'a'.repeat(22)}`;
  const YOUTUBE = 'a0000000-0000-4000-8000-000000000003';
  const grant = (overrides: Row = {}): Row => ({ org_id: ORG, channel_id: CHANNEL, grant_ends_at: null, ...overrides });

  beforeEach(() => {
    vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`);
    state.db.tables.publishing_accounts?.push({ id: YOUTUBE, org_id: ORG, platform: 'youtube', external_id: CHANNEL });
    state.db.tables.portability_grants = [grant()];
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is told that Google may end that with the connection', async () => {
    expect(await leavingWithAccount(ORG, YOUTUBE)).toEqual({ cancelled: 0, atPlatform: 0, endsExport: true });
    expect(await leavingWithAccount(ORG, PAGE)).not.toHaveProperty('endsExport');
  });

  it.each([
    ['another workspace gave it', () => (state.db.tables.portability_grants = [grant({ org_id: OTHER_ORG })])],
    ['it has ended already', () => (state.db.tables.portability_grants = [grant({ grant_ends_at: '2026-01-01T00:00:00.000Z' })])],
    ['it could not be read', () => (state.db.failures = { portability_grants: { code: '42P01', message: 'no such table' } })],
  ])('is told nothing of it when %s', async (_why, arrange) => {
    arrange();
    expect(await leavingWithAccount(ORG, YOUTUBE)).toEqual({ cancelled: 0, atPlatform: 0 });
  });

  it('reads nothing of it while the way is shut', async () => {
    vi.stubEnv('DOOR_TRIALS', '');
    expect(await leavingWithAccount(ORG, YOUTUBE)).toEqual({ cancelled: 0, atPlatform: 0 });
    expect(state.db.queries.map((query) => query.table)).not.toContain('portability_grants');
  });
});

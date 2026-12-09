import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The daily sweep of kept covers (ADR-157), at `sweepKeptCovers`: once a day, at its minute, a cover whose publication
 * has ended or is gone is let go, and one kept within the last hour, or whose publication still waits, stays. An
 * in-memory Supabase holds the bucket and the rows; another organisation's covers and rows stand beside this one's, a
 * file that is not a cover is never touched, and a list or a read that fails lets nothing go.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const pub = (n: number): string => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** 2026-12-10 at 03:17 UTC, the sweep's minute. */
const DUE = Date.parse('2026-12-10T03:17:20.000Z');
const HOURS_AGO = (hours: number): string => new Date(DUE - hours * 60 * 60_000).toISOString();

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { coverSweepDue, sweepKeptCovers } = await import('./cover-sweep');

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const keep = (orgId: string, name: string, createdAt: string): void => {
  state.db.objects[`covers/${orgId}/${name}`] = { bytes: JPEG, contentType: 'image/jpeg', createdAt };
};
const publication = (n: number, status: string, orgId = ORG): Row => ({ id: pub(n), org_id: orgId, status });
const kept = (): string[] => Object.keys(state.db.objects).sort();

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.publications = [publication(1, 'published'), publication(2, 'scheduled'), publication(5, 'cancelled', OTHER_ORG), publication(6, 'processing', OTHER_ORG)];
  keep(ORG, `${pub(1)}.jpg`, HOURS_AGO(30)); // ended: let go
  keep(ORG, `${pub(2)}.jpg`, HOURS_AGO(30)); // still waits: stays
  keep(ORG, `${pub(3)}.jpg`, HOURS_AGO(30)); // its row is gone: let go
  keep(ORG, `${pub(4)}.jpg`, HOURS_AGO(0.5)); // kept within the hour, its row maybe not written yet: stays
  keep(ORG, 'not-a-cover.txt', HOURS_AGO(30)); // never ours to judge: stays
  keep(OTHER_ORG, `${pub(5)}.jpg`, HOURS_AGO(30)); // another organisation's, ended: let go
  keep(OTHER_ORG, `${pub(6)}.jpg`, HOURS_AGO(30)); // another organisation's, on its way: stays
});

describe('sweepKeptCovers', () => {
  it('lets go, at its minute, the covers nobody waits for, in every organisation, and counts them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await sweepKeptCovers({ now: DUE })).toBe(3);
    expect(kept()).toEqual(
      [`covers/${ORG}/${pub(2)}.jpg`, `covers/${ORG}/${pub(4)}.jpg`, `covers/${ORG}/not-a-cover.txt`, `covers/${OTHER_ORG}/${pub(6)}.jpg`].sort(),
    );
  });

  it('asks about each organisation’s covers with that organisation’s id alone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await sweepKeptCovers({ now: DUE });

    const reads = queriesBy(state.db, 'admin').filter((query) => query.table === 'publications');
    expect(reads.map((query) => query.filters.find(([column]) => column === 'org_id')?.[2]).sort()).toEqual([ORG, OTHER_ORG].sort());
  });

  it('does nothing outside its minute', async () => {
    expect(await sweepKeptCovers({ now: DUE + 60_000 })).toBe(0);
    expect(kept()).toHaveLength(7);
    expect(state.db.calls).toEqual([]);
  });

  it('lets nothing go when the bucket cannot be listed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures['storage:list'] = { code: '503', message: 'storage is away' };

    expect(await sweepKeptCovers({ now: DUE })).toBe(0);
    expect(kept()).toHaveLength(7);
  });

  it('lets nothing go when the publications cannot be read: a cover is never let go on a guess', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures.publications = { code: '57014', message: 'canceling statement due to statement timeout' };

    expect(await sweepKeptCovers({ now: DUE })).toBe(0);
    expect(kept()).toHaveLength(7);
  });

  it('says in the log what it let go, since every cover it finds is one a path should have let go', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await sweepKeptCovers({ now: DUE });
    expect(said.mock.calls.map((call) => String(call[0])).join('\n')).toContain(`let go 2 covers nobody waited for in organisation ${ORG}`);
  });
});

describe('coverSweepDue', () => {
  it('is due once a day, at 03:17 UTC', () => {
    expect(coverSweepDue(DUE)).toBe(true);
    expect(coverSweepDue(Date.parse('2026-12-10T03:16:59.000Z'))).toBe(false);
    expect(coverSweepDue(Date.parse('2026-12-10T03:18:00.000Z'))).toBe(false);
    expect(coverSweepDue(Date.parse('2026-12-10T15:17:00.000Z'))).toBe(false);
  });
});

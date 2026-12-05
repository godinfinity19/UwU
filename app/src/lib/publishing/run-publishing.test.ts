import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * Where each run's clips went, as the History tab shows a video (ADR-148): the platforms its clips are up on, the
 * ones they are on their way to, and how many publications failed. Another organisation's rows stand beside this
 * one's, so a dropped filter shows.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const RUN = 'c0000000-0000-4000-8000-000000000001';
const OTHER_RUN = 'c0000000-0000-4000-8000-000000000002';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000001';
const PAGE = 'a0000000-0000-4000-8000-000000000002';
const TIKTOK = 'a0000000-0000-4000-8000-000000000003';
const THEIRS = 'a0000000-0000-4000-8000-000000000009';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { readPublishedByRun } = await import('./run-publishing');

let clip = 0;
const publication = (account: string, status: string, overrides: Row = {}): Row => {
  clip += 1;
  return { id: `b-${clip}`, org_id: ORG, account_id: account, run_id: RUN, clip_number: clip, status, updated_at: `2026-11-18T00:${String(clip).padStart(2, '0')}:00.000Z`, ...overrides };
};

beforeEach(() => {
  clip = 0;
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [
    { id: INSTAGRAM, org_id: ORG, platform: 'instagram' },
    { id: PAGE, org_id: ORG, platform: 'facebook' },
    { id: TIKTOK, org_id: ORG, platform: 'tiktok' },
    { id: THEIRS, org_id: OTHER_ORG, platform: 'youtube' },
  ];
});

describe('readPublishedByRun', () => {
  it('names each platform a run’s clips are up on once, and the ones they are on their way to', async () => {
    state.db.tables.publications = [
      publication(INSTAGRAM, 'published'),
      publication(INSTAGRAM, 'published'),
      publication(PAGE, 'scheduled'),
      publication(TIKTOK, 'draft'),
      publication(PAGE, 'cancelled', { run_id: OTHER_RUN }),
    ];
    const read = await readPublishedByRun(ORG);
    expect(read).toEqual({
      [RUN]: { went: ['instagram', 'tiktok'], waiting: ['facebook'], failed: 0 },
      [OTHER_RUN]: { went: [], waiting: [], failed: 0 },
    });
  });

  it('counts a platform among where a run went once one clip is up there, though another is still on its way', async () => {
    state.db.tables.publications = [publication(PAGE, 'published'), publication(PAGE, 'uploading'), publication(INSTAGRAM, 'failed')];
    expect(await readPublishedByRun(ORG)).toEqual({ [RUN]: { went: ['facebook'], waiting: [], failed: 1 } });
  });

  it('reads this organisation’s publications and accounts and nobody else’s', async () => {
    state.db.tables.publications = [publication(INSTAGRAM, 'published'), publication(THEIRS, 'published', { org_id: OTHER_ORG, run_id: OTHER_RUN })];
    expect(await readPublishedByRun(ORG)).toEqual({ [RUN]: { went: ['instagram'], waiting: [], failed: 0 } });
    for (const query of queriesBy(state.db, 'admin')) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });
});

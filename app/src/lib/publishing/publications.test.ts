import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * What the Processing page reads of an organisation's publishing (ADR-122), at `recentPublications`: an in-memory
 * Supabase records the query. Another organisation's rows stand beside this one's, so a dropped filter shows; the
 * newest come first and the list stops at its limit; and a row is handed over as a page may see it, never with the
 * platform's own ids or the words it was sent with.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const RUN = 'c0000000-0000-4000-8000-000000000001';
const ACCOUNT = 'a0000000-0000-4000-8000-000000000001';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { recentPublications } = await import('./publications');

const publication = (n: number, overrides: Row = {}): Row => ({
  id: `b0000000-0000-4000-8000-00000000000${n}`,
  org_id: ORG,
  account_id: ACCOUNT,
  run_id: RUN,
  clip_number: n,
  status: 'published',
  external_id: `platform-id-${n}`,
  container_id: null,
  permalink: `https://example.com/reel/${n}`,
  caption: 'the words it was sent with',
  options: {},
  error: null,
  scheduled_for: null,
  created_at: `2026-11-18T0${n}:00:00.000Z`,
  updated_at: `2026-11-18T0${n}:30:00.000Z`,
  ...overrides,
});

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.publications = [publication(1), publication(2), publication(3), publication(4, { org_id: OTHER_ORG })];
});

describe('recentPublications', () => {
  it('reads this organisation’s publications and nobody else’s, the newest first', async () => {
    const recent = await recentPublications(ORG, 10);
    expect(recent).toMatchObject([{ clipNumber: 3 }, { clipNumber: 2 }, { clipNumber: 1 }]);
    const [query] = queriesBy(state.db, 'admin');
    expect(query).toMatchObject({ table: 'publications', op: 'select' });
    expect(query?.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('stops at its limit', async () => {
    expect(await recentPublications(ORG, 2)).toHaveLength(2);
  });

  it('hands a row over as a page may see it', async () => {
    const [newest] = (await recentPublications(ORG, 1)) as readonly object[];
    expect(newest).toEqual({
      id: 'b0000000-0000-4000-8000-000000000003',
      accountId: ACCOUNT,
      runId: RUN,
      clipNumber: 3,
      status: 'published',
      permalink: 'https://example.com/reel/3',
      error: null,
      scheduledFor: null,
      updatedAt: '2026-11-18T03:30:00.000Z',
    });
  });
});

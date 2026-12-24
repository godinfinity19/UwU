import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublishRequest } from '@/lib/publishing/options/types';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const RUN = '44444444-4444-4444-8444-000000000013';
const JOB = '55555555-5555-4555-8555-555555555555';
const ACCOUNT = '33333333-3333-4333-8333-333333333331';

const state: { db: FakeDatabase } = { db: fakeDatabase() };
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { discardPlainDrafts, keepDrafts, listDrafts, plainDraftsBefore, settleDraft } = await import('./clip-drafts');

/**
 * The drafts the pipeline prepares, at the seam the conductor and the page call: each clip's request is kept once
 * (a retried step or a second delivery writes nothing over it), a run's drafts are read in the organisation that
 * asks, each request read again with the server's schema (one it no longer takes reads as nothing to send), and a
 * draft moves on (sent, set aside) only while it still waits, and only in its own organisation.
 */

const request = (clip: number): PublishRequest => ({
  runId: RUN,
  clip,
  accountIds: [ACCOUNT],
  when: { mode: 'now' },
  facebook: null,
  instagram: { caption: 'What changed in a year.', hashtags: ['podcast'], shareToFeed: true, collaborators: [], peopleTags: [], coverAtMs: null, audioName: '', trial: 'off', aiLabel: false },
  youtube: null,
  tiktok: null,
  snapchat: null,
  x: null,
  pinterest: null,
  vimeo: null,
  stories: null,
});

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.clip_drafts = [];
});

describe('the drafts of a run', () => {
  it('keeps each clip’s request once, in the organisation and with the job that prepared it', async () => {
    const first = await keepDrafts(ORG, RUN, JOB, [
      { clip: 1, request: request(1), written: true, sensitive: [] },
      { clip: 2, request: request(2), written: false, sensitive: ['health-claim'] },
    ]);
    expect(first).toEqual({ kept: 2 });
    const again = await keepDrafts(ORG, RUN, JOB, [{ clip: 1, request: request(1), written: false, sensitive: [] }]);
    expect(again).toEqual({ kept: 0 });
    const rows = state.db.tables.clip_drafts!;
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.org_id === ORG && row.job_id === JOB && row.run_id === RUN)).toBe(true);
    // the first one kept stands: a retried step never writes over it
    expect(rows.find((row) => row.clip === 1)?.written).toBe(true);
  });

  it('reads a run’s drafts in the organisation that asks, by clip, each request read again with the server’s schema', async () => {
    state.db.tables.clip_drafts = [
      { id: 'd2', org_id: ORG, run_id: RUN, job_id: JOB, clip: 2, request: request(2), written: true, sensitive: [], status: 'ready', sent_at: null },
      { id: 'd1', org_id: ORG, run_id: RUN, job_id: JOB, clip: 1, request: { not: 'a request' }, written: true, sensitive: [], status: 'ready', sent_at: null },
      { id: 'dx', org_id: OTHER_ORG, run_id: RUN, job_id: null, clip: 3, request: request(3), written: true, sensitive: [], status: 'ready', sent_at: null },
    ];
    const drafts = await listDrafts(ORG, RUN);
    if (!Array.isArray(drafts)) throw new Error('drafts were not read');
    expect(drafts.map((draft) => draft.clip)).toEqual([1, 2]);
    expect(drafts[0]?.request).toBeNull();
    expect(drafts[1]?.request?.instagram?.caption).toBe('What changed in a year.');
    for (const query of state.db.queries) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('moves a draft on only while it waits, and only in its own organisation', async () => {
    state.db.tables.clip_drafts = [
      { id: 'd1', org_id: ORG, run_id: RUN, job_id: JOB, clip: 1, request: request(1), written: true, sensitive: [], status: 'ready', sent_at: null },
      { id: 'dx', org_id: OTHER_ORG, run_id: RUN, job_id: null, clip: 3, request: request(3), written: true, sensitive: [], status: 'ready', sent_at: null },
    ];
    expect(await settleDraft(ORG, 'd1', 'sent', '2026-11-29T12:00:00.000Z')).toBe(true);
    expect(await settleDraft(ORG, 'd1', 'discarded', '2026-11-29T12:01:00.000Z')).toBe(false);
    expect(await settleDraft(ORG, 'dx', 'discarded', '2026-11-29T12:01:00.000Z')).toBe(false);
    const rows = state.db.tables.clip_drafts!;
    expect(rows.find((row) => row.id === 'd1')).toMatchObject({ status: 'sent', sent_at: '2026-11-29T12:00:00.000Z' });
    expect(rows.find((row) => row.id === 'dx')).toMatchObject({ status: 'ready' });
  });

  it('drops a draft’s words when it is published or set aside, so they are kept only as a publication’s', async () => {
    const at = '2026-11-29T12:02:00.000Z';
    for (const [status, sentAt] of [['sent', at], ['discarded', null]] as const) {
      state.db.tables.clip_drafts = [
        { id: 'd2', org_id: ORG, run_id: RUN, job_id: JOB, clip: 2, request: request(2), written: true, sensitive: [], status: 'ready', sent_at: null },
      ];
      expect(await settleDraft(ORG, 'd2', status, at)).toBe(true);
      expect(state.db.tables.clip_drafts[0]).toMatchObject({ status, sent_at: sentAt });
      expect(state.db.tables.clip_drafts[0]?.request).toEqual({});
    }
  });
});

/**
 * A draft in our plain words is named by its video's title as YouTube gave it, so it is kept no longer than that title
 * may be (`kept-facts.ts`): found by its age across organisations, or set aside with its run.
 */
describe('the drafts in our plain words', () => {
  const draft = (id: string, overrides: Record<string, unknown> = {}) => ({
    id, org_id: ORG, run_id: RUN, job_id: JOB, clip: 1, request: request(1), written: false, sensitive: [], status: 'ready', sent_at: null, created_at: '2026-11-29T12:00:00.000Z', ...overrides,
  });

  it('are found by their age in every organisation, the oldest first and no more than asked, and nothing else is', async () => {
    state.db.tables.clip_drafts = [
      draft('newer', { created_at: '2026-11-30T12:00:00.000Z', org_id: OTHER_ORG }),
      draft('oldest'),
      draft('written', { written: true }),
      draft('sent', { status: 'sent' }),
      draft('young', { created_at: '2026-12-20T12:00:00.000Z' }),
    ];
    expect(await plainDraftsBefore('2026-12-01T00:00:00.000Z', 10)).toEqual([{ id: 'oldest', orgId: ORG }, { id: 'newer', orgId: OTHER_ORG }]);
    expect(await plainDraftsBefore('2026-12-01T00:00:00.000Z', 1)).toEqual([{ id: 'oldest', orgId: ORG }]);
    state.db.failures.clip_drafts = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await plainDraftsBefore('2026-12-01T00:00:00.000Z', 10)).toMatchObject({ ok: false });
  });

  it('of some runs are set aside with their words, in their own organisation, and one the writer wrote or one sent stays', async () => {
    const stays = [draft('written', { written: true }), draft('sent', { status: 'sent' }), draft('elsewhere', { run_id: JOB }), draft('theirs', { org_id: OTHER_ORG })];
    state.db.tables.clip_drafts = [draft('d1'), ...stays.map((row) => ({ ...row }))];
    expect(await discardPlainDrafts(ORG, [RUN])).toBe(1);
    expect(state.db.tables.clip_drafts![0]).toMatchObject({ status: 'discarded', request: {}, sent_at: null });
    expect(state.db.tables.clip_drafts!.slice(1)).toEqual(stays);
    state.db.failures['clip_drafts:update'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await discardPlainDrafts(ORG, [RUN])).toMatchObject({ ok: false });
  });
});

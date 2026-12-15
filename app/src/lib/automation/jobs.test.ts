import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const RUN = '12121212-1212-4212-8212-121212121212';
const PAGE = '88888888-8888-4888-8888-888888888888';
const NOW = Date.parse('2026-11-29T12:00:00.000Z');

const state: { db: FakeDatabase } = { db: fakeDatabase() };
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { planForLink, queueManualJob, FIRST_LOOK_MS } = await import('./jobs');
const { readJobPlan } = await import('./settings');

/**
 * A pasted link through the pipeline (ADR-143): the plan its job carries is the one its run was started with (clips or
 * stories, how many, the picture, the accounts meant), its clips and stories waiting as drafts, and stories with their
 * hook lines; the job waits for the run where full automation's would, once per run.
 */

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.automation_jobs = [];
});

describe('a pasted link’s plan', () => {
  it('carries a clips run’s choices and accounts with its hook lines, waiting as drafts, and is one its schema takes', () => {
    const plan = planForLink({ quality: 'fast', count: 4 }, [PAGE], 'en');
    expect(plan).toEqual({
      v: 1,
      format: 'clips',
      clips: { v: 1, count: 4, quality: 'fast', hooks: true, destinations: [PAGE], youtubePrivacy: 'public', pinterestBoards: {}, locale: 'en', publish: { mode: 'drafts' } },
    });
    expect(readJobPlan(plan)).toEqual(plan);
  });

  it('burns no line over a clips run whose own workflow drew its hook lines in its render (ADR-166)', () => {
    const plan = planForLink({ quality: 'fhd', count: 5 }, [PAGE], 'ar', true);
    expect(plan).toMatchObject({ format: 'clips', clips: { hooks: false, count: 5, quality: 'fhd' } });
    expect(readJobPlan(plan)).toEqual(plan);
  });

  it('carries a stories run’s style with its hook lines, waiting as drafts', () => {
    const plan = planForLink({ format: 'stories', style: 'passage', quality: 'max', count: 6 }, [PAGE], 'ar');
    expect(plan).toMatchObject({ format: 'stories', stories: { style: 'passage', count: 6, hooks: true, destinations: [PAGE], publish: { mode: 'drafts' } } });
    expect(readJobPlan(plan)).toEqual(plan);
  });
});

describe('a pasted link’s job', () => {
  it('waits for its run where full automation’s would, in its organisation, started by hand', async () => {
    const plan = planForLink({ quality: 'fast', count: 3 }, [PAGE], 'ar');
    expect(await queueManualJob(ORG, INSTALL, RUN, plan, NOW)).toBe(true);
    expect(state.db.tables.automation_jobs).toEqual([
      expect.objectContaining({ org_id: ORG, trigger: 'manual', install_id: INSTALL, run_id: RUN, settings: plan, step: 'make', next_at: new Date(NOW + FIRST_LOOK_MS).toISOString() }),
    ]);
  });

  it('is queued once per run, however often its start is delivered', async () => {
    state.db.unique = { automation_jobs: ['run_id'] };
    const plan = planForLink({ quality: 'fast', count: 3 }, [PAGE], 'ar');
    expect(await queueManualJob(ORG, INSTALL, RUN, plan, NOW)).toBe(true);
    expect(await queueManualJob(ORG, INSTALL, RUN, plan, NOW)).toBe(true);
    expect(state.db.tables.automation_jobs).toHaveLength(1);
  });
});

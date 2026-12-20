import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const SOURCE = '44444444-4444-4444-8444-444444444444';
const AUTOMATION = '33333333-3333-4333-8333-333333333333';
const NOW = Date.parse('2026-11-28T12:00:00.000Z');
const HOUR = 3600_000;

const state = vi.hoisted(() => ({ list: vi.fn(), recheck: vi.fn() }));
const db: { current: FakeDatabase } = { current: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(db.current, 'admin') }));
vi.mock('./sources', async (importOriginal) => ({ ...(await importOriginal<typeof import('./sources')>()), listSource: state.list, recheckPending: state.recheck }));

const { planAutomation, AUTOMATIONS_READ, DUE_PER_MINUTE, LOOKS_PER_MINUTE } = await import('./watch');

/**
 * Full automation's watch at its seam (PRD-31, ADR-139): each minute, the sources of turned-on automations are looked
 * at when their look is older than six hours; each turned-on automation gets one job per video it should work on (the
 * channel's newest video it takes, and every one published since it was turned on), never twice; and the due jobs are
 * named for the queue.
 */

const video = (id: string, publishedAt: string, overrides: Row = {}): Row => ({
  id,
  org_id: ORG,
  source_id: SOURCE,
  video_id: id.slice(0, 11).padEnd(11, 'a'),
  published_at: publishedAt,
  list_key: `${publishedAt}|${id.slice(0, 11).padEnd(11, 'a')}`,
  eligibility: 'eligible',
  state: 'listed',
  run_id: null,
  ...overrides,
});

beforeEach(() => {
  db.current = fakeDatabase();
  db.current.unique = { automation_jobs: ['automation_id', 'video_row_id'] };
  db.current.tables.automations = [{ id: AUTOMATION, org_id: ORG, source_id: SOURCE, enabled: true, enabled_at: '2026-11-28T00:00:00.000Z' }];
  db.current.tables.source_channels = [{ id: SOURCE, org_id: ORG, first_page_at: new Date(NOW - HOUR).toISOString() }];
  db.current.tables.channel_videos = [];
  db.current.tables.automation_jobs = [];
  state.list.mockReset();
  state.list.mockResolvedValue({ videos: [], cursor: null, more: false });
  state.recheck.mockReset();
  state.recheck.mockResolvedValue(0);
});

const jobsFor = () => (db.current.tables.automation_jobs ?? []).map((row) => row.video_row_id).sort();

describe('planAutomation', () => {
  it('gives the channel’s newest video a job when the automation is turned on, and every video published since', async () => {
    db.current.tables.channel_videos = [
      video('new2', '2026-11-28T10:00:00.000Z'),
      video('new1', '2026-11-28T06:00:00.000Z'),
      video('old2', '2026-11-27T10:00:00.000Z'),
      video('old1', '2026-11-26T10:00:00.000Z'),
    ];
    const plan = await planAutomation(NOW);
    expect(jobsFor()).toEqual(['new1', 'new2']);
    expect(plan).toMatchObject({ queued: 2 });
  });

  it('gives the newest video a job though it was published before the automation was turned on, and no older one', async () => {
    db.current.tables.channel_videos = [video('old2', '2026-11-27T10:00:00.000Z'), video('old1', '2026-11-26T10:00:00.000Z')];
    await planAutomation(NOW);
    expect(jobsFor()).toEqual(['old2']);
  });

  it('never walks back through the channel: once the newest is worked on, older videos get no job', async () => {
    db.current.tables.channel_videos = [video('old2', '2026-11-27T10:00:00.000Z', { run_id: 'run' }), video('old1', '2026-11-26T10:00:00.000Z')];
    await planAutomation(NOW);
    expect(jobsFor()).toEqual([]);
  });

  it('gives no job to a video it does not take, one removed, or one worked on, and never a second job to a video', async () => {
    db.current.tables.channel_videos = [
      video('short', '2026-11-28T11:00:00.000Z', { eligibility: 'short' }),
      video('gone', '2026-11-28T10:00:00.000Z', { state: 'removed' }),
      video('worked', '2026-11-28T09:00:00.000Z', { run_id: 'run' }),
      video('fresh', '2026-11-28T08:00:00.000Z'),
    ];
    db.current.tables.automation_jobs = [{ id: 'j', org_id: ORG, automation_id: AUTOMATION, video_row_id: 'fresh', step: 'make', next_at: new Date(NOW + HOUR).toISOString() }];
    const plan = await planAutomation(NOW);
    expect(jobsFor()).toEqual(['fresh']);
    expect(plan).toMatchObject({ queued: 0 });
  });

  it('looks at a source whose look is older than six hours, a few a minute, the oldest first, and leaves fresh ones', async () => {
    db.current.tables.automations = Array.from({ length: LOOKS_PER_MINUTE + 2 }, (_, i) => ({
      id: `a${i}`,
      org_id: ORG,
      source_id: `s${i}`,
      enabled: true,
      enabled_at: '2026-11-28T00:00:00.000Z',
    }));
    db.current.tables.source_channels = Array.from({ length: LOOKS_PER_MINUTE + 2 }, (_, i) => ({
      id: `s${i}`,
      org_id: ORG,
      first_page_at: i === 0 ? new Date(NOW - HOUR).toISOString() : new Date(NOW - 7 * HOUR - i * 1000).toISOString(),
    }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const plan = await planAutomation(NOW);
    expect(plan).toMatchObject({ looked: LOOKS_PER_MINUTE });
    const looked = state.list.mock.calls.map((call) => call[1]);
    expect(looked).not.toContain('s0');
    expect(looked[0]).toBe(`s${LOOKS_PER_MINUTE + 1}`);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('asks YouTube nothing for a source looked at within six hours', async () => {
    const plan = await planAutomation(NOW);
    expect(state.list).not.toHaveBeenCalled();
    expect(plan).toMatchObject({ looked: 0 });
  });

  it('names the due jobs of every organisation, the oldest first, and none that is done, failed or not due', async () => {
    db.current.tables.automations = [];
    db.current.tables.automation_jobs = [
      { id: 'late', org_id: OTHER_ORG, step: 'make', next_at: new Date(NOW - 2 * HOUR).toISOString() },
      { id: 'due', org_id: ORG, step: 'start', next_at: new Date(NOW - HOUR).toISOString() },
      { id: 'later', org_id: ORG, step: 'start', next_at: new Date(NOW + HOUR).toISOString() },
      { id: 'done', org_id: ORG, step: 'done', next_at: new Date(NOW - HOUR).toISOString() },
      { id: 'failed', org_id: ORG, step: 'failed', next_at: new Date(NOW - HOUR).toISOString() },
    ];
    const plan = await planAutomation(NOW);
    expect(plan).toMatchObject({ due: [{ org: OTHER_ORG, id: 'late' }, { org: ORG, id: 'due' }] });
    expect(DUE_PER_MINUTE).toBeGreaterThan(0);
  });

  it('reads the videos of each automation within its own organisation', async () => {
    db.current.tables.channel_videos = [video('theirs', '2026-11-28T10:00:00.000Z', { org_id: OTHER_ORG })];
    await planAutomation(NOW);
    expect(jobsFor()).toEqual([]);
    // the queue's read: the eligible videos (the recheck reads the pending ones across sources first)
    const read = db.current.queries.find((query) => query.table === 'channel_videos' && query.filters.some(([column, op]) => column === 'eligibility' && op === 'eq'));
    expect(read?.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('asks again about a source’s drafts whose facts are due, before the new videos get their jobs', async () => {
    db.current.tables.channel_videos = [
      video('draft', '2026-11-28T09:00:00.000Z', { eligibility: 'not-public', facts_at: new Date(NOW - 2 * HOUR).toISOString() }),
    ];
    const order: string[] = [];
    state.recheck.mockImplementation(async () => {
      order.push('recheck');
      return 1;
    });
    const plan = await planAutomation(NOW);
    expect(state.recheck).toHaveBeenCalledWith(ORG, SOURCE, NOW);
    expect(plan).toMatchObject({ rechecked: 1 });
    expect(order).toEqual(['recheck']);
  });

  it('asks nothing about drafts whose facts are still fresh, videos already taken, worked on or gone, nor another organisation’s', async () => {
    db.current.tables.channel_videos = [
      video('fresh', '2026-11-28T09:00:00.000Z', { eligibility: 'not-public', facts_at: new Date(NOW - 5 * 60_000).toISOString() }),
      video('unwatched', '2026-11-28T09:00:00.000Z', { source_id: 'elsewhere', eligibility: 'not-public', facts_at: null }),
      video('taken', '2026-11-27T09:00:00.000Z', { facts_at: null }),
      video('worked', '2026-11-28T09:00:00.000Z', { eligibility: 'not-public', facts_at: null, run_id: 'run' }),
      video('removed', '2026-11-28T09:00:00.000Z', { eligibility: 'not-public', facts_at: null, state: 'removed' }),
      video('theirs', '2026-11-28T09:00:00.000Z', { org_id: OTHER_ORG, eligibility: 'not-public', facts_at: null }),
    ];
    const plan = await planAutomation(NOW);
    expect(state.recheck).not.toHaveBeenCalled();
    expect(plan).toMatchObject({ rechecked: 0 });
  });

  describe('serves every turned-on automation, however many (W-216)', () => {
    const automationId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const sourceId = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
    const many = (count: number) => {
      db.current.tables.automations = Array.from({ length: count }, (_, i) => ({
        id: automationId(i + 1),
        org_id: i % 3 === 0 ? OTHER_ORG : ORG,
        source_id: sourceId(i + 1),
        enabled: true,
        enabled_at: '2026-11-28T00:00:00.000Z',
      }));
      db.current.tables.source_channels = Array.from({ length: count }, (_, i) => ({ id: sourceId(i + 1), org_id: i % 3 === 0 ? OTHER_ORG : ORG, first_page_at: new Date(NOW - HOUR).toISOString() }));
      db.current.tables.channel_videos = Array.from({ length: count }, (_, i) =>
        video(`v${String(i + 1).padStart(10, '0')}`, '2026-11-28T10:00:00.000Z', { org_id: i % 3 === 0 ? OTHER_ORG : ORG, source_id: sourceId(i + 1) }),
      );
    };
    const minutesUntilAllServed = async (count: number, limit: number): Promise<number> => {
      for (let minute = 1; minute <= limit; minute += 1) {
        await planAutomation(NOW + minute * 60_000);
        if ((db.current.tables.automation_jobs ?? []).length === count) return minute;
      }
      return Number.POSITIVE_INFINITY;
    };

    it('gives the 201st automation its job by the second minute', async () => {
      many(AUTOMATIONS_READ + 1);
      expect(await minutesUntilAllServed(AUTOMATIONS_READ + 1, 3)).toBe(2);
    });

    it('starts over after the last: a new video of the first automation gets its job within the next round', async () => {
      many(AUTOMATIONS_READ + 1);
      await minutesUntilAllServed(AUTOMATIONS_READ + 1, 3);
      db.current.tables.channel_videos?.push(video('fresh000001', '2026-11-28T11:00:00.000Z', { org_id: OTHER_ORG, source_id: sourceId(1) }));
      await planAutomation(NOW + 3 * 60_000);
      await planAutomation(NOW + 4 * 60_000);
      expect(jobsFor()).toContain('fresh000001');
    });

    it('serves 1,001 automations within the minutes their count asks, and starts over after the last', async () => {
      many(1001);
      expect(await minutesUntilAllServed(1001, 10)).toBe(Math.ceil(1001 / AUTOMATIONS_READ));
      const before = db.current.tables.automation_jobs?.length;
      await planAutomation(NOW + 7 * 60_000);
      expect(db.current.tables.automation_jobs?.length).toBe(before);
    });

    it('still serves every automation when one is added or removed at the cursor between two minutes', async () => {
      many(AUTOMATIONS_READ + 50);
      await planAutomation(NOW + 60_000);
      const served = new Set((db.current.tables.automation_jobs ?? []).map((row) => row.automation_id));
      const last = [...served].sort().at(-1);
      db.current.tables.automations = (db.current.tables.automations ?? []).filter((row) => row.id !== last);
      db.current.tables.automations.push({ id: automationId(999_999), org_id: ORG, source_id: sourceId(2), enabled: true, enabled_at: '2026-11-28T00:00:00.000Z' });
      await planAutomation(NOW + 120_000);
      const after = new Set((db.current.tables.automation_jobs ?? []).map((row) => row.automation_id));
      expect(db.current.tables.automations.map((row) => String(row.id)).filter((id) => !after.has(id))).toEqual([]);
    });
  });
});

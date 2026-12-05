import { describe, expect, it } from 'vitest';

import type { WorkflowRun } from '@/lib/workspace/types';

import { INSIGHT_DAYS, insightsOf, scaleTopOf, spanDays } from './insights-model';

/**
 * The Insights tab's figures (ADR-148): the last thirty days of a workflow's videos, day by day in the owner's
 * timezone, and where the clips of the videos it made went.
 */

const NOW = new Date('2026-12-05T10:00:00Z'); // noon in Cairo

let seq = 0;
function run(status: WorkflowRun['status'], finishedAt: string | null, startedAt: string | null = finishedAt): WorkflowRun {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    orgId: '00000000-0000-4000-8000-0000000000aa',
    connectionId: '00000000-0000-4000-8000-0000000000bb',
    installId: '00000000-0000-4000-8000-0000000000cc',
    engineRunId: `e${seq}`,
    engineWorkflowId: 'w1',
    workflowName: null,
    status,
    startedAt,
    finishedAt,
    error: null,
    syncedAt: '2026-12-05T10:00:00Z',
    progress: null,
    request: null,
  };
}

describe('spanDays', () => {
  it('counts back from today across a month’s end, oldest first', () => {
    expect(spanDays('2026-12-02', 4)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });

  it('crosses a year and a leap day by the calendar alone', () => {
    expect(spanDays('2028-03-01', 3)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(spanDays('2027-01-01', 2)).toEqual(['2026-12-31', '2027-01-01']);
  });
});

describe('insightsOf', () => {
  it('draws every day of the span, today last, a day nothing ended on as zero', () => {
    const shown = insightsOf([], {}, NOW);
    expect(shown.days).toHaveLength(INSIGHT_DAYS);
    expect(shown.days.at(-1)).toEqual({ key: '2026-12-05', made: 0, failed: 0 });
    expect(shown.days[0]?.key).toBe('2026-11-06');
    expect(shown).toMatchObject({ made: 0, failed: 0, peak: 0, platforms: [] });
  });

  it('buckets a video by the day it ended in Cairo, not in UTC', () => {
    // 22:30 UTC on the 4th is half past midnight on the 5th in Cairo
    const shown = insightsOf([run('succeeded', '2026-12-04T22:30:00Z')], {}, NOW);
    expect(shown.days.at(-1)).toMatchObject({ made: 1 });
    expect(shown.days.at(-2)).toMatchObject({ made: 0 });
  });

  it('falls back on the start of a video that ended without saying when', () => {
    const shown = insightsOf([run('failed', null, '2026-12-03T09:00:00Z')], {}, NOW);
    expect(shown.days.find((day) => day.key === '2026-12-03')).toMatchObject({ failed: 1 });
  });

  it('leaves out what waits, works or was stopped, and what ended before the span', () => {
    const shown = insightsOf(
      [run('queued', null, null), run('running', null, '2026-12-05T08:00:00Z'), run('cancelled', '2026-12-05T08:00:00Z'), run('succeeded', '2026-11-05T09:00:00Z')],
      {},
      NOW,
    );
    expect(shown).toMatchObject({ made: 0, failed: 0, peak: 0 });
  });

  it('totals made and failed, and finds the tallest day', () => {
    const shown = insightsOf(
      [
        run('succeeded', '2026-12-01T09:00:00Z'),
        run('succeeded', '2026-12-01T10:00:00Z'),
        run('failed', '2026-12-01T11:00:00Z'),
        run('succeeded', '2026-12-04T09:00:00Z'),
      ],
      {},
      NOW,
    );
    expect(shown).toMatchObject({ made: 3, failed: 1, peak: 3 });
  });

  it('counts each made video once on every platform a clip of it is up on, most first, ties in the platforms’ order', () => {
    const a = run('succeeded', '2026-12-01T09:00:00Z');
    const b = run('succeeded', '2026-12-02T09:00:00Z');
    const c = run('failed', '2026-12-02T09:00:00Z');
    const old = run('succeeded', '2026-10-01T09:00:00Z');
    const shown = insightsOf([a, b, c, old], {
      [a.id]: { went: ['instagram', 'tiktok'], waiting: [], failed: 0 },
      [b.id]: { went: ['tiktok', 'facebook'], waiting: ['youtube'], failed: 0 },
      [c.id]: { went: ['youtube'], waiting: [], failed: 0 },
      [old.id]: { went: ['x'], waiting: [], failed: 0 },
    }, NOW);
    expect(shown.platforms).toEqual([
      { platform: 'tiktok', videos: 2 },
      { platform: 'facebook', videos: 1 },
      { platform: 'instagram', videos: 1 },
    ]);
  });

  it('says nothing of where the videos went when that could not be read', () => {
    expect(insightsOf([run('succeeded', '2026-12-01T09:00:00Z')], null, NOW).platforms).toBeNull();
  });
});

describe('scaleTopOf', () => {
  it('never draws one video on one day as a wall', () => {
    expect(scaleTopOf(0)).toBe(4);
    expect(scaleTopOf(1)).toBe(4);
    expect(scaleTopOf(4)).toBe(4);
  });

  it('rounds the tallest day up to a step read at a glance', () => {
    expect(scaleTopOf(5)).toBe(6);
    expect(scaleTopOf(9)).toBe(10);
    expect(scaleTopOf(13)).toBe(15);
    expect(scaleTopOf(31)).toBe(40);
    expect(scaleTopOf(130)).toBe(200);
  });
});

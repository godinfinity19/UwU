import { dayKeyIn } from '@/lib/format';
import { inPlatformOrder, type PublishedByRun } from '@/lib/publishing/published';
import { endedOn } from '@/lib/runs/processing';
import type { WorkflowRun } from '@/lib/workspace/types';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── Insights: the workflow's last thirty days (ADR-148) ──────────────────────
 *
 * The owner's word of 2026-12-04: the three figures that stood above History become one chart in a place of its own.
 * Each day of the span is a bar of the videos that ended on it, made and failed, in the owner's timezone (the day a
 * calendar cell is bucketed by, `dayKeyIn`), and beside it where the clips of those videos went. Pure and client-safe:
 * the page hands in the pinned instant (`nowInstant`), so the server's markup and the browser's are the same.
 */

/** How many days the tab looks back over, today included. */
export const INSIGHT_DAYS = 30;

export type InsightDay = {
  /** YYYY-MM-DD in the owner's timezone */
  readonly key: string;
  readonly made: number;
  readonly failed: number;
};

export type PlatformReach = {
  readonly platform: PublishingPlatform;
  /** how many of the span's videos have a clip up on the platform, or handed to it as a draft */
  readonly videos: number;
};

export type Insights = {
  /** every day of the span, oldest first and today last, a day nothing ended on included */
  readonly days: readonly InsightDay[];
  readonly made: number;
  readonly failed: number;
  /** the tallest day: its made and failed together */
  readonly peak: number;
  /** where the span's videos went, most first and ties in the platforms' one order; null when that could not be read */
  readonly platforms: readonly PlatformReach[] | null;
};

/** The span's days, oldest first: arithmetic on the calendar date itself, so no change of the clocks moves a day. */
export function spanDays(today: string, span: number): string[] {
  const [year = 1970, month = 1, day = 1] = today.split('-').map(Number);
  return Array.from({ length: span }, (_, i) => new Date(Date.UTC(year, month - 1, day - (span - 1 - i))).toISOString().slice(0, 10));
}

/** The span's videos, day by day, and where they went. A video that waits, works or was stopped ended nothing yet. */
export function insightsOf(runs: readonly WorkflowRun[], published: PublishedByRun | null, now: Date, span = INSIGHT_DAYS): Insights {
  const days = spanDays(dayKeyIn(now), span).map((key) => ({ key, made: 0, failed: 0 }));
  const at = new Map(days.map((day, i) => [day.key, i]));
  const reach = new Map<PublishingPlatform, number>();
  for (const run of runs) {
    if (run.status !== 'succeeded' && run.status !== 'failed') continue;
    const ended = endedOn(run);
    const day = ended === null ? undefined : days[at.get(ended) ?? -1];
    if (!day) continue;
    if (run.status === 'failed') {
      day.failed += 1;
      continue;
    }
    day.made += 1;
    for (const platform of published?.[run.id]?.went ?? []) reach.set(platform, (reach.get(platform) ?? 0) + 1);
  }
  const platforms =
    published === null
      ? null
      : inPlatformOrder(reach.keys())
          .map((platform) => ({ platform, videos: reach.get(platform) ?? 0 }))
          .sort((a, b) => b.videos - a.videos);
  return {
    days,
    made: days.reduce((sum, day) => sum + day.made, 0),
    failed: days.reduce((sum, day) => sum + day.failed, 0),
    peak: days.reduce((most, day) => Math.max(most, day.made + day.failed), 0),
    platforms,
  };
}

/**
 * The top of the chart's scale: the tallest day rounded up to a step a person reads at a glance (2, 5, 10, then
 * powers of ten), never under four, so one video on one day is not drawn as a wall.
 */
export function scaleTopOf(peak: number): number {
  if (peak <= 4) return 4;
  const step = peak <= 10 ? 2 : peak <= 25 ? 5 : peak <= 50 ? 10 : 10 ** Math.floor(Math.log10(peak));
  return Math.ceil(peak / step) * step;
}

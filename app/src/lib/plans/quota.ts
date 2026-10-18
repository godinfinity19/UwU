/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The monthly quota — the one plan limit this codebase can actually enforce.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * SERVER-ONLY. Reads through the service-role client, so it must never be
 * imported from a client component.
 *
 * ## Why the limit is counted in SOURCE VIDEOS and not in reels
 *
 * A plan promises "one source video a month, which yields three reels". Only the
 * first half of that sentence is ours to hold. The "three" is
 * `moments.slice(0, 3)` inside the workflow JSON, and that workflow runs on the
 * CUSTOMER'S OWN n8n server — they can open the node and change the number, and
 * nothing in this dashboard would ever know. A limit enforced somewhere the
 * customer controls is not a limit.
 *
 * So the gate sits where the job is ADMITTED, not where clips are cut. The two
 * admission paths — `startClipJob` and `processLatest` — share the `runTrigger`
 * scaffold in `app/(dashboard)/pipeline/actions.ts`, and `assertMonthlyQuota`
 * belongs there, before `createPipelineTrigger(orgId)`. NOT inside
 * `createPipelineTrigger` itself: `publishClipToTargets` and the publish-due
 * cron construct the same trigger, and a spent quota must refuse NEW source
 * videos, never strand clips that were already cut. `source_videos` —
 * org-scoped, one row per accepted video — is the natural denominator.
 *
 * ## Why the month boundary is Africa/Cairo and not UTC
 *
 * A UTC month rolls over at 02:00 Cairo time (03:00 in summer), which means an
 * owner working on the evening of the 31st would watch their quota reset in the
 * middle of that evening, and an owner working on the evening of the 1st would
 * find it already spent. The window has to be the one on the wall behind them.
 */

import { UserFacingError } from '@/lib/errors';
import { fullDate } from '@/lib/format';
import { TZ } from '@/lib/now';
import { nextPlanAfter, planFor, type Plan } from '@/lib/plans/catalog';
import { mapSettings, type SettingsRow } from '@/lib/studio/map';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Tier } from '@/lib/types';

export type QuotaVerdict = {
  /** false means the next job must be refused */
  allowed: boolean;
  /** source videos this org accepted since the window opened */
  used: number;
  /** the plan's allowance for the window */
  limit: number;
  remaining: number;
  /** ready to show a person — Arabic, and it says which plan and when it resets */
  message: string;
  tier: Tier;
  /** reels the allowance is expected to yield — promised by the plan, not gated */
  reelAllowance: number;
  /** the instant the window opened, in UTC — the same bound the count used */
  periodStart: string;
  /** the instant it reopens */
  periodEnd: string;
};

/* ── the Cairo month boundary ────────────────────────────────────────────── */

/**
 * `hourCycle: 'h23'` rather than `hour12: false`: the latter is specified to
 * produce "24" for midnight on some engines, which would push the boundary a
 * whole day.
 */
const WALL_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function wallClockIn(instant: Date): WallClock {
  const parts = new Map(
    WALL_CLOCK.formatToParts(instant)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
  return {
    year: parts.get('year') ?? 0,
    month: parts.get('month') ?? 1,
    day: parts.get('day') ?? 1,
    hour: parts.get('hour') ?? 0,
    minute: parts.get('minute') ?? 0,
    second: parts.get('second') ?? 0,
  };
}

/** how far ahead of UTC the zone runs at this instant (Egypt: +2h, +3h in DST) */
function offsetMsAt(instant: Date): number {
  const wall = wallClockIn(instant);
  const asIfUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  // the wall clock has second granularity, so the sub-second part must not count
  return asIfUtc - Math.floor(instant.getTime() / 1_000) * 1_000;
}

/**
 * The UTC instant at which the given Cairo month began.
 *
 * Two passes, because the offset used to place the boundary has to be the offset
 * in force AT the boundary, not the one in force now — they differ across a
 * daylight-saving change. The second pass reads the offset at the candidate and
 * converges; a third would change nothing.
 */
function cairoMonthStart(now: Date, monthsAhead = 0): Date {
  const wall = wallClockIn(now);
  const naive = Date.UTC(wall.year, wall.month - 1 + monthsAhead, 1, 0, 0, 0);
  let instant = naive - offsetMsAt(new Date(naive));
  instant = naive - offsetMsAt(new Date(instant));
  return new Date(instant);
}

/* ── the tier this org is on ─────────────────────────────────────────────── */

/**
 * The workspace's tier, straight from `settings`.
 *
 * It goes through `mapSettings` rather than reading the column directly so that
 * the "anything unrecognised is `free`" rule lives in exactly one place. A gate
 * that resolves an unknown value differently from the badge in the sidebar is a
 * gate nobody can reason about — and erring towards `free` is the safe end:
 * granting a paid allowance to a workspace that never bought one is the worse
 * failure.
 */
export async function getOrgTier(orgId: string): Promise<Tier> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('settings').select('*').eq('org_id', orgId).maybeSingle();
  if (error) {
    console.error('[quota] settings read failed:', error.message);
    throw new UserFacingError('Could not read organization plan — please try again shortly.');
  }
  return mapSettings(data as SettingsRow | null).tier;
}

/* ── the check ───────────────────────────────────────────────────────────── */

function verdictMessage(plan: Plan, used: number, remaining: number, periodEnd: Date): string {
  if (remaining > 0) {
    return `${remaining} of ${plan.monthlySourceVideos} source videos remaining on ${plan.nameAr} this month.`;
  }
  const renewal = `Quota renews on ${fullDate(periodEnd.toISOString())}`;
  const next = nextPlanAfter(plan.id);
  const route = next
    ? `Upgrade to ${next.nameAr} from the Subscription & Usage page for a higher limit.`
    : 'Contact us from the Subscription & Usage page for a higher limit.';
  return `${plan.nameAr} limit reached: ${used} of ${plan.monthlySourceVideos} source videos used this month. ${renewal}. ${route}`;
}

/**
 * How much of this calendar month's allowance the org has spent, and whether one
 * more source video may be admitted.
 *
 * The tier is a parameter rather than a second query so the caller can reuse a
 * tier it already holds, and so this function stays a single read.
 *
 * @param orgId the organization the job would run for
 * @param tier  the workspace's subscription tier (see {@link getOrgTier})
 * @returns the counts, the verdict, and an Arabic sentence explaining it
 * @throws UserFacingError when the count cannot be read — an unverifiable quota
 *         refuses loudly rather than admitting the job by default
 */
export async function checkMonthlyQuota(orgId: string, tier: Tier): Promise<QuotaVerdict> {
  const plan = planFor(tier);
  const now = new Date();
  const periodStart = cairoMonthStart(now);
  const periodEnd = cairoMonthStart(now, 1);

  const admin = createSupabaseAdminClient();
  const { count, error } = await admin
    .from('source_videos')
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId)
    .gte('created_at', periodStart.toISOString());

  if (error) {
    console.error('[quota] source_videos count failed:', error.message);
    throw new UserFacingError('Could not verify monthly plan quota — please try again shortly.');
  }

  const used = count ?? 0;
  const remaining = Math.max(0, plan.monthlySourceVideos - used);

  return {
    allowed: remaining > 0,
    used,
    limit: plan.monthlySourceVideos,
    remaining,
    message: verdictMessage(plan, used, remaining, periodEnd),
    tier,
    reelAllowance: plan.monthlySourceVideos * plan.reelsPerSourceVideo,
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
  };
}

/**
 * The gate itself, as one call.
 *
 * Resolves the tier and refuses with the verdict's own sentence when the month is
 * spent — so the person is told which plan, how many, and when it renews, rather
 * than being handed a generic failure. Returns the verdict when the job may run,
 * for callers that want to log the remaining allowance.
 *
 * @throws UserFacingError when the allowance is exhausted or unreadable
 */
export async function assertMonthlyQuota(orgId: string): Promise<QuotaVerdict> {
  const verdict = await checkMonthlyQuota(orgId, await getOrgTier(orgId));
  if (!verdict.allowed) throw new UserFacingError(verdict.message);
  return verdict;
}

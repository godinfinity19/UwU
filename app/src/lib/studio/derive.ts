/**
 * ⚠️ DEMO DATA / DEMO LOGIC — NOT the application's data layer.
 *
 * This file arrived with the transplanted design system. It exists so the landing
 * page's hero can render a miniature dashboard with live-looking numbers, and so
 * the shell components have something to bind to. Every number it produces is
 * invented.
 *
 * The REAL data layer is Supabase, reached from Server Components and Server
 * Actions via app/src/lib/data/* and app/src/lib/supabase/*. If you are looking
 * for clips, posts, sources or settings, this is not it.
 *
 * Never import this from a dashboard route.
 */
import { ANALYTICS_CAPABILITY, canAct, capability, type CapabilityKey } from '@/lib/capability';
import type { MessageKey, Params } from '@/lib/messages';
import { dayKeyIn, hourIn, hoursSince, weekdayIn } from '@/lib/format';
import { nowInstant } from '@/lib/now';
import {
  EXPECTED_SEC,
  PLATFORMS,
  PLATFORM_KEY,
  type Clip,
  type ClipStatus,
  type Connection,
  type Goal,
  type Platform,
  type Post,
  type Run,
  type SourceVideo,
  type StudioData,
} from '@/lib/types';

/**
 * The linkage layer.
 *
 * Every cross-container number in the product is computed here, once, as a pure
 * function of the data. No component counts anything itself. That single rule is
 * the only reason the KPI, the platform table, the goal ring and the calendar
 * cannot contradict each other — not discipline, not review, just the absence of
 * a second place to compute.
 *
 * The six product rules, and where each one lives:
 *
 *  R1  every failure surfaces in the overview with a route to its fix  → deriveAlerts
 *  R2  connections are the sole authority on whether publishing works  → deriveConnections / canPublishTo
 *  R3  one publish moves the KPI, the platform stats and the goal      → derivePublishing / deriveGoals
 *  R4  n8n's state decides whether the primary button acts or repairs  → deriveAutomation
 *  R5  opportunities are rules-engine output, never an authored list   → OPPORTUNITY_RULES
 *  R6  a new workspace is guided, never rendered as a wall of zeroes   → heroStateFor
 */

const DAY = 86_400_000;

/* ── sources ─────────────────────────────────────────────────────────────── */

export type SourcesView = {
  all: SourceVideo[];
  done: SourceVideo[];
  /** claimed by a live run — this is a state, not an error */
  processing: SourceVideo[];
  failed: SourceVideo[];
  queued: SourceVideo[];
  /**
   * Claimed more than an hour ago. The claim is what stops two runs racing for
   * the same video; the cost is that a crashed run leaves the row held, so held
   * rows have to be visible or they stay held forever.
   */
  staleClaims: SourceVideo[];
};

export function deriveSources(sources: SourceVideo[]): SourcesView {
  const processing = sources.filter((s) => s.status === 'processing');
  return {
    all: sources,
    done: sources.filter((s) => s.status === 'done'),
    processing,
    failed: sources.filter((s) => s.status === 'error'),
    queued: sources.filter((s) => s.status === 'queued'),
    staleClaims: processing.filter((s) => s.claimedAt !== null && hoursSince(s.claimedAt) > 1),
  };
}

/**
 * The honest quality readout.
 *
 * A 9:16 crop taken out of a 16:9 frame is only `height × 9/16` wide — 607px out
 * of a 1080p source. Scaling that to 1080×1920 is always an enlargement, and CRF
 * 17 preserves it faithfully but cannot invent detail that was never recorded.
 * Saying so on the clip is cheap; discovering it after publishing is not.
 */
export function deriveQuality(source: Pick<SourceVideo, 'width' | 'height'>) {
  if (source.width === null || source.height === null) return { known: false as const };
  const cropWidth = Math.round((source.height * 9) / 16);
  const upscale = 1080 / cropWidth;
  return {
    known: true as const,
    sourceWidth: source.width,
    sourceHeight: source.height,
    cropWidth,
    cropHeight: source.height,
    upscale,
    /** past this the enlargement stops being invisible at a glance */
    soft: upscale > 1.6,
  };
}

/* ── clips ───────────────────────────────────────────────────────────────── */

export type ClipsView = {
  all: Clip[];
  byStatus: Record<ClipStatus, Clip[]>;
  counts: Record<ClipStatus, number>;
  total: number;
  /** the working set the pipeline page shows — everything not yet archived */
  active: Clip[];
  uncaptioned: Clip[];
  noThumbnail: Clip[];
  readyHighScore: Clip[];
  averageVirality: number;
};

const emptyByStatus = (): Record<ClipStatus, Clip[]> => ({
  draft: [],
  approved: [],
  scheduled: [],
  published: [],
  failed: [],
  rejected: [],
});

export function deriveClips(clips: Clip[]): ClipsView {
  const byStatus = emptyByStatus();
  for (const c of clips) byStatus[c.status].push(c);

  const counts = Object.fromEntries(
    (Object.keys(byStatus) as ClipStatus[]).map((k) => [k, byStatus[k].length]),
  ) as Record<ClipStatus, number>;

  const scored = clips.filter((c) => c.status === 'draft' || c.status === 'approved');

  return {
    all: clips,
    byStatus,
    counts,
    total: clips.length,
    active: clips.filter((c) => c.status === 'draft' || c.status === 'approved' || c.status === 'scheduled'),
    uncaptioned: clips.filter((c) => !c.hasCaptions),
    noThumbnail: clips.filter((c) => !c.hasThumbnail),
    readyHighScore: scored.filter((c) => c.viralityScore >= 85),
    averageVirality: clips.length === 0 ? 0 : Math.round(clips.reduce((a, c) => a + c.viralityScore, 0) / clips.length),
  };
}

/* ── publishing (R3) ─────────────────────────────────────────────────────── */

export type PublishingView = {
  /** distinct clips that reached `published` — the unit the owner thinks in */
  publishedClips: number;
  /** clip × platform rows — a different unit, so it gets a different word */
  publishedPosts: number;
  /** 14 daily buckets, oldest first */
  trend: number[];
  trendLabels: string[];
  perPlatform: { platform: Platform; posts: number; labelKey: MessageKey }[];
  monthToDate: number;
  /** the same span of the previous month, day-aligned */
  previousMonthToDate: number;
  monthDelta: number;
  scheduledCount: number;
  overdue: Post[];
  failedPosts: Post[];
};

export function derivePublishing(clips: Clip[], posts: Post[]): PublishingView {
  const published = posts.filter((p) => p.status === 'published' && p.publishedAt !== null);
  const publishedClipIds = new Set(clips.filter((c) => c.status === 'published').map((c) => c.id));

  /* Fourteen daily buckets keyed on the owner's timezone, not UTC — a post at
     01:00 Cairo belongs to that day, and bucketing on UTC would move it. */
  const trend: number[] = Array<number>(14).fill(0);
  const trendLabels: string[] = [];
  for (let i = 13; i >= 0; i -= 1) trendLabels.push(dayKeyIn(new Date(nowInstant().getTime() - i * DAY)));

  const slotOf = new Map(trendLabels.map((k, i) => [k, i]));
  for (const p of published) {
    const slot = slotOf.get(dayKeyIn(p.publishedAt as string));
    if (slot !== undefined) trend[slot] = (trend[slot] ?? 0) + 1;
  }

  const perPlatform = PLATFORMS.map((platform) => ({
    platform,
    posts: published.filter((p) => p.platform === platform).length,
    labelKey: PLATFORM_KEY[platform],
  }));

  /**
   * Month over month, **day-aligned**.
   *
   * Comparing 27 elapsed days against a full 31 is the most common lie a
   * dashboard tells, and it always reads as a decline. The previous window is
   * cut at the same offset into the month.
   */
  const monthStart = Date.UTC(nowInstant().getUTCFullYear(), nowInstant().getUTCMonth(), 1);
  const elapsed = nowInstant().getTime() - monthStart;
  const prevMonthStart = Date.UTC(nowInstant().getUTCFullYear(), nowInstant().getUTCMonth() - 1, 1);
  const prevCut = prevMonthStart + elapsed;

  const firstPublish = new Map<string, number>();
  for (const p of published) {
    if (!publishedClipIds.has(p.clipId)) continue;
    const t = new Date(p.publishedAt as string).getTime();
    const prev = firstPublish.get(p.clipId);
    if (prev === undefined || t < prev) firstPublish.set(p.clipId, t);
  }
  const stamps = [...firstPublish.values()];

  const monthToDate = stamps.filter((t) => t >= monthStart && t <= nowInstant().getTime()).length;
  const previousMonthToDate = stamps.filter((t) => t >= prevMonthStart && t < prevCut).length;

  const scheduled = posts.filter((p) => p.status === 'scheduled');

  return {
    publishedClips: publishedClipIds.size,
    publishedPosts: published.length,
    trend,
    trendLabels,
    perPlatform,
    monthToDate,
    previousMonthToDate,
    monthDelta: monthToDate - previousMonthToDate,
    scheduledCount: scheduled.length,
    overdue: scheduled.filter((p) => p.scheduledAt !== null && new Date(p.scheduledAt).getTime() < nowInstant().getTime()),
    failedPosts: posts.filter((p) => p.status === 'failed'),
  };
}

/* ── best time to post ───────────────────────────────────────────────────── */

/**
 * A 14-day series behind each of the four headline numbers.
 *
 * A KPI is a single number, and a single number cannot say whether it is rising,
 * falling or flat — which is usually the question the reader actually has. These
 * are the shapes drawn beside each one.
 *
 * **Every series is counted from real rows**, bucketed against the SAME day keys
 * `derivePublishing` uses, so the sparkline under a number and the trend chart
 * elsewhere on the page cannot disagree. Where a metric has no honest daily
 * series it is not invented — `virality` is the average of the clips *created*
 * that day and is null-filled (0) on days with none, which the chart renders as a
 * gap in the line rather than a drop to zero.
 */
export type KpiSeries = {
  /** distinct clips that reached `published`, per day */
  publishedClips: number[];
  /** clip × platform rows published, per day — the same buckets as `trend` */
  publishedPosts: number[];
  /** drafts created per day: the inflow of review work */
  awaitingReview: number[];
  /** mean virality of the clips created that day */
  virality: number[];
  /** the day keys all four are aligned to, oldest first */
  labels: string[];
};

export function deriveKpiSeries(data: StudioData): KpiSeries {
  const labels: string[] = [];
  for (let i = 13; i >= 0; i -= 1) labels.push(dayKeyIn(new Date(nowInstant().getTime() - i * DAY)));
  const slotOf = new Map(labels.map((k, i) => [k, i]));

  const publishedPosts = Array<number>(14).fill(0);
  const clipsPerDay: Array<Set<string>> = labels.map(() => new Set());
  for (const p of data.posts) {
    if (p.status !== 'published' || p.publishedAt === null) continue;
    const slot = slotOf.get(dayKeyIn(p.publishedAt));
    if (slot === undefined) continue;
    publishedPosts[slot] = (publishedPosts[slot] ?? 0) + 1;
    clipsPerDay[slot]?.add(p.clipId);
  }

  const awaitingReview = Array<number>(14).fill(0);
  const viralitySum = Array<number>(14).fill(0);
  const viralityCount = Array<number>(14).fill(0);
  for (const c of data.clips) {
    const slot = slotOf.get(dayKeyIn(c.createdAt));
    if (slot === undefined) continue;
    if (c.status === 'draft') awaitingReview[slot] = (awaitingReview[slot] ?? 0) + 1;
    viralitySum[slot] = (viralitySum[slot] ?? 0) + c.viralityScore;
    viralityCount[slot] = (viralityCount[slot] ?? 0) + 1;
  }

  return {
    publishedClips: clipsPerDay.map((s) => s.size),
    publishedPosts,
    awaitingReview,
    virality: viralitySum.map((sum, i) => {
      const n = viralityCount[i] ?? 0;
      return n === 0 ? 0 : Math.round(sum / n);
    }),
    labels,
  };
}

export type Slot ={ day: number; hour: number; score: number; samples: number };

export type BestTimeView = {
  /** 7 × 24, row-major from Saturday — null where there is no sample at all */
  grid: (number | null)[][];
  top: Slot[];
  samples: number;
  /** true when there was too little data and Egyptian defaults were used */
  isDefault: boolean;
  max: number;
};

/** the fallback, labelled as a fallback everywhere it is rendered */
const DEFAULT_SLOTS: Slot[] = [
  { day: 0, hour: 21, score: 0, samples: 0 },
  { day: 2, hour: 20, score: 0, samples: 0 },
  { day: 4, hour: 22, score: 0, samples: 0 },
  { day: 5, hour: 14, score: 0, samples: 0 },
  { day: 6, hour: 19, score: 0, samples: 0 },
];

const MIN_SAMPLES = 8;

/**
 * Ranked by engagement, **normalised per platform**, then Laplace-smoothed.
 *
 * Two corrections, both of which the naive version gets wrong:
 *
 * **1 — never average raw engagement across platforms.** YouTube likes run in
 * the hundreds to thousands and Facebook's in the tens to hundreds. Averaging
 * them produces a ranking of *which hour happened to carry more YouTube posts*,
 * dressed up as a ranking of hours. So each post is scored against its own
 * platform's mean, and 1.0 means "typical for this platform".
 *
 * **2 — smooth toward the mean.** Even normalised, one lucky post in an
 * otherwise empty hour outranks a slot with twenty solid ones. Three
 * pseudo-observations at 1.0 hold a thin cell near average until it has earned
 * its place — which is the entire reason a "best time to post" number is worth
 * showing at all.
 */
export function deriveBestTime(posts: Post[]): BestTimeView {
  const usable = posts.filter((p) => p.status === 'published' && p.publishedAt !== null && p.likes !== null);

  const engagementOf = (p: Post) => (p.likes ?? 0) + (p.comments ?? 0) * 3;

  // per-platform means — the denominator that makes the scales comparable
  const platformMean = new Map<Platform, number>();
  for (const platform of PLATFORMS) {
    const rows = usable.filter((p) => p.platform === platform);
    if (rows.length === 0) continue;
    platformMean.set(platform, rows.reduce((a, p) => a + engagementOf(p), 0) / rows.length);
  }

  const sum: number[][] = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const n: number[][] = Array.from({ length: 7 }, () => Array<number>(24).fill(0));

  for (const p of usable) {
    const at = p.publishedAt as string;
    // Saturday-first, matching the Egyptian week the calendar renders
    const day = (weekdayIn(at) + 1) % 7;
    const hour = hourIn(at);
    const mean = platformMean.get(p.platform) ?? 0;
    if (mean <= 0) continue;
    const relative = engagementOf(p) / mean;

    const sRow = sum[day];
    const nRow = n[day];
    if (!sRow || !nRow) continue;
    sRow[hour] = (sRow[hour] ?? 0) + relative;
    nRow[hour] = (nRow[hour] ?? 0) + 1;
  }

  /* normalised, so the prior is 1.0 by construction rather than by measurement */
  const PRIOR = 1;
  const ALPHA = 3;

  const grid: (number | null)[][] = Array.from({ length: 7 }, () => Array<number | null>(24).fill(null));
  const slots: Slot[] = [];

  for (let d = 0; d < 7; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      const count = n[d]?.[h] ?? 0;
      if (count === 0) continue;
      const smoothed = ((sum[d]?.[h] ?? 0) + ALPHA * PRIOR) / (count + ALPHA);
      const row = grid[d];
      if (row) row[h] = smoothed;
      slots.push({ day: d, hour: h, score: smoothed, samples: count });
    }
  }

  const isDefault = usable.length < MIN_SAMPLES;

  return {
    grid,
    /* ties broken by sample count: between two cells the smoothing has pulled
       to the same place, the better-evidenced one is the better answer */
    top: isDefault
      ? DEFAULT_SLOTS
      : [...slots].sort((a, b) => b.score - a.score || b.samples - a.samples).slice(0, 5),
    samples: usable.length,
    isDefault,
    max: slots.reduce((a, s) => Math.max(a, s.score), 0),
  };
}

/* ── goals (R3) ──────────────────────────────────────────────────────────── */

export type GoalView = {
  goal: Goal;
  achieved: number;
  /** what the pace implies by now — the honest comparison, not target vs total */
  expected: number;
  pct: number;
  elapsedPct: number;
  ahead: boolean;
  remaining: number;
  daysLeft: number;
};

export function deriveGoals(goals: Goal[], clips: Clip[], posts: Post[]): GoalView[] {
  /* Counted from published clips, never stored. This is exactly why the ring
     and the KPI cannot drift apart: they are one count, read twice. */
  const publishedIds = new Set(clips.filter((c) => c.status === 'published').map((c) => c.id));
  const firstPublish = new Map<string, number>();
  for (const p of posts) {
    if (p.status !== 'published' || p.publishedAt === null || !publishedIds.has(p.clipId)) continue;
    const t = new Date(p.publishedAt).getTime();
    const prev = firstPublish.get(p.clipId);
    if (prev === undefined || t < prev) firstPublish.set(p.clipId, t);
  }
  const stamps = [...firstPublish.values()];

  return goals.map((goal) => {
    const from = new Date(goal.startsAt).getTime();
    const to = new Date(goal.endsAt).getTime();
    const achieved = stamps.filter((t) => t >= from && t < to).length;

    const elapsed = Math.min(1, Math.max(0, (nowInstant().getTime() - from) / (to - from)));
    const expected = Math.round(goal.target * elapsed);

    return {
      goal,
      achieved,
      expected,
      pct: Math.min(100, Math.round((achieved / goal.target) * 100)),
      elapsedPct: Math.round(elapsed * 100),
      ahead: achieved >= expected,
      remaining: Math.max(0, goal.target - achieved),
      daysLeft: Math.max(0, Math.ceil((to - nowInstant().getTime()) / DAY)),
    };
  });
}

/* ── connections (R2) ────────────────────────────────────────────────────── */

export type TokenHealth = {
  connection: Connection;
  /** hours until the token dies; null when there is nothing to expire */
  hoursLeft: number | null;
  /** the distinction the UI must not flatten into one badge */
  willAutoRenew: boolean;
  urgent: boolean;
};

export type ConnectionsView = {
  all: Connection[];
  connected: Connection[];
  blocked: Connection[];
  health: TokenHealth[];
  publishable: Platform[];
  needsAppConfig: Connection[];
};

export function deriveConnections(connections: Connection[]): ConnectionsView {
  const health: TokenHealth[] = connections.map((connection) => {
    const hoursLeft = connection.expiresAt === null ? null : -hoursSince(connection.expiresAt);
    const willAutoRenew = connection.renewal !== 'manual-only';
    return {
      connection,
      hoursLeft,
      willAutoRenew,
      /* A token that renews itself is not urgent at four hours; one that cannot
         is urgent at four *days*. Same number, different meaning — which is why
         renewal is modelled as a kind and not as a date. */
      urgent:
        hoursLeft !== null &&
        connection.status !== 'disconnected' &&
        (willAutoRenew ? hoursLeft < 6 : hoursLeft < 24 * 14),
    };
  });

  return {
    all: connections,
    connected: connections.filter((c) => c.status === 'connected'),
    blocked: connections.filter((c) => c.blockedBy !== null),
    health,
    publishable: connections.filter((c) => c.status === 'connected').map((c) => c.platform),
    needsAppConfig: connections.filter((c) => !c.appConfigured),
  };
}

export function canPublishTo(connections: Connection[], platform: Platform): boolean {
  return connections.some((c) => c.platform === platform && c.status === 'connected');
}

/* ── automation (R4) ─────────────────────────────────────────────────────── */

export type AutomationView = {
  online: boolean;
  lastPulse: string | null;
  failedRuns: number;
  /**
   * The header's primary button changes *identity*, not just its enabled state.
   * A greyed-out "Process latest video" says nothing about what to do next;
   * "Connect n8n" says exactly what to do, and goes where it is done. Same slot,
   * different job.
   */
  primaryAction: { labelKey: MessageKey; href: string; repair: boolean };
};

export function deriveAutomation(n8n: StudioData['n8n']): AutomationView {
  const online = n8n.connected && n8n.workflowInstalled;
  return {
    online,
    lastPulse: n8n.lastPulse,
    failedRuns: n8n.failedRuns,
    primaryAction: online
      ? { labelKey: 'auto.process', href: '/studio', repair: false }
      : n8n.connected
        ? { labelKey: 'auto.installWorkflow', href: '/connections', repair: true }
        : { labelKey: 'auto.connectN8n', href: '/connections', repair: true },
  };
}

/* ── runs & the activity centre ──────────────────────────────────────────── */

export type RunView = {
  run: Run;
  elapsedSec: number;
  expectedSec: number;
  /**
   * Elapsed time against the expected duration, capped at 98. It never reaches
   * 100 while the run is live, because a bar sitting full is worse than one that
   * admits it is still going — and past the expected duration the *copy* changes
   * instead of the bar freezing.
   */
  progress: number;
  overrunning: boolean;
};

export type ActivityView = {
  running: RunView[];
  recentFailures: Run[];
  /** the polling cadence, declared in one place rather than scattered */
  pollMs: number;
  anyRunning: boolean;
};

export function deriveRuns(runs: Run[], panelOpen: boolean): ActivityView {
  const running = runs
    .filter((r) => r.status === 'running')
    .map((run) => {
      const elapsedSec = Math.max(0, hoursSince(run.startedAt) * 3_600);
      const expectedSec = EXPECTED_SEC[run.kind];
      return {
        run,
        elapsedSec,
        expectedSec,
        progress: Math.min(98, Math.round((elapsedSec / expectedSec) * 100)),
        overrunning: elapsedSec > expectedSec,
      };
    });

  return {
    running,
    recentFailures: runs.filter((r) => r.status === 'failed'),
    pollMs: panelOpen ? 4_000 : running.length > 0 ? 2_500 : 15_000,
    anyRunning: running.length > 0,
  };
}

/* ── the reconciler ──────────────────────────────────────────────────────── */

export type StuckPublish = { clip: Clip; minutesHeld: number; expectedSec: number };

/**
 * A publish webhook returning 200 means n8n *accepted* the request — not that
 * the upload succeeded. If the run then dies at any node, the clip sits in
 * "publishing" forever. These are the rows that will be walked back.
 *
 * The direction is the whole design: the reconciler only ever moves a clip
 * **backwards**, to `approved`. It never advances anything to `published`. The
 * worst outcome of being wrong backwards is that somebody presses publish again;
 * the worst outcome of being wrong forwards is a duplicate that cannot be undone.
 */
export function deriveReconciler(clips: Clip[]): StuckPublish[] {
  return clips
    .filter((c) => c.publishingSince !== null)
    .map((clip) => ({
      clip,
      minutesHeld: Math.round(hoursSince(clip.publishingSince as string) * 60),
      expectedSec: EXPECTED_SEC.publish,
    }))
    .filter((s) => s.minutesHeld * 60 > s.expectedSec * 3);
}

/* ── the publish guard ───────────────────────────────────────────────────── */

export type GuardVerdict =
  | { allowed: true; requiresConfirmation: boolean }
  | {
      allowed: false;
      /** in the owner's words — as a key, so it can be in the owner's language */
      reasonKey: MessageKey;
      params?: Params;
      /** which rule refused, and where to go change it */
      causeLabelKey: MessageKey;
      causeHref: string;
      /** null when the rule is live; otherwise the capability that is not binding */
      notEnforced: CapabilityKey | null;
    };

/**
 * The one function every publish path passes through — the pipeline button, the
 * calendar, the scheduler, and eventually the assistant's tools.
 *
 * It returns a verdict rather than throwing, so the caller can render the reason
 * instead of a stack trace, and it names *which rule* refused, so the reader can
 * go and change it. A refusal without a route is a dead end.
 */
export function evaluatePublishGuard(input: {
  platform: Platform;
  connections: Connection[];
  settings: StudioData['settings'];
  publishedToday: number;
  clipStatus: ClipStatus;
}): GuardVerdict {
  const { platform, connections, settings, publishedToday: todayCount, clipStatus } = input;

  /**
   * 1 — human review.
   *
   * This used to be "the rule with no setting attached", and it was the source of
   * a real contradiction: the guard refused every draft while
   * `publishClipToTargets` let one through, so whether a draft could publish
   * depended on which door you came in by. It is now a switch the owner owns, on
   * `/content/settings`, and BOTH doors read it.
   *
   * `published` is never re-publishable regardless of the switch — that is a
   * double-post, not a review question, and the per-(clip, platform) lock in the
   * action is the real defence. Refusing it here too means the sheet says so
   * before the click rather than after.
   */
  const reviewed = clipStatus === 'approved' || (settings.allowPublishWithoutReview && clipStatus === 'draft');
  if (!reviewed) {
    return {
      allowed: false,
      reasonKey: 'guard.notApproved',
      causeLabelKey: 'guard.reviewIt',
      causeHref: '/content/settings',
      notEnforced: null,
    };
  }

  // 2 — the connection is the authority (R2)
  const connection = connections.find((c) => c.platform === platform);
  if (!connection || connection.status !== 'connected') {
    return {
      allowed: false,
      reasonKey: (connection?.blockedBy?.reasonKey as MessageKey) ?? 'blk.notConnected',
      params: { name: PLATFORM_KEY[platform], ...(connection?.blockedBy?.reasonParams ?? {}) },
      causeLabelKey: (connection?.blockedBy?.fixLabelKey as MessageKey) ?? 'action.openConnections',
      causeHref: connection?.blockedBy?.fixHref ?? '/connections',
      notEnforced: null,
    };
  }

  // 3 — the daily ceiling, declared as not-yet-binding rather than skipped in silence
  if (todayCount >= settings.dailyPostLimit) {
    return {
      allowed: false,
      reasonKey: 'guard.dailyLimit',
      params: { n: todayCount, limit: settings.dailyPostLimit },
      causeLabelKey: 'set.f.dailyLimit',
      causeHref: '/settings',
      notEnforced: capability('settings.dailyLimit').state === 'planned' ? 'settings.dailyLimit' : null,
    };
  }

  return {
    allowed: true,
    requiresConfirmation: settings.requirePublishConfirmation && canAct('settings.publishConfirmation'),
  };
}

export function publishedToday(posts: Post[]): number {
  const today = dayKeyIn(nowInstant());
  return posts.filter((p) => p.status === 'published' && p.publishedAt !== null && dayKeyIn(p.publishedAt) === today)
    .length;
}

/* ── alerts (R1) ─────────────────────────────────────────────────────────── */

/**
 * An alert carries **keys and parameters**, never a sentence.
 *
 * A pure function that formats Arabic is a pure function that can only ever
 * speak Arabic — and this layer feeds the hero, so getting it wrong makes the
 * most visible surface in the product untranslatable. `detailRaw` is the one
 * exception: a platform's own error message is reproduced verbatim, because a
 * translated error is an error you cannot search for.
 */
export type Alert = {
  id: string;
  tone: 'critical' | 'warning';
  titleKey: MessageKey;
  detailKey: MessageKey;
  params?: Params;
  /** the platform's own words, shown instead of `detailKey` when present */
  detailRaw?: string;
  fixHref: string;
  fixLabelKey: MessageKey;
};

/**
 * Everything that blocks shipping arrives here, from whichever module noticed
 * it, and always with a route to its fix. A failure that only exists inside the
 * card that produced it is a failure the owner finds tomorrow.
 */
export function deriveAlerts(input: {
  connections: ConnectionsView;
  automation: AutomationView;
  sources: SourcesView;
  publishing: PublishingView;
  reconciler: StuckPublish[];
}): Alert[] {
  const out: Alert[] = [];

  for (const c of input.connections.blocked) {
    if (c.blockedBy === null) continue;
    out.push({
      id: `conn-${c.platform}`,
      tone: c.status === 'expired' ? 'critical' : 'warning',
      titleKey: c.status === 'expired' ? 'alert.conn.expired' : 'alert.conn.notConnected',
      /**
       * The alert's own consequence line, not `blockedBy.reasonKey`.
       *
       * That reason is written to stand alone — it names its own subject and its
       * own state, because on the connections card and in the refusal panel it
       * is the only sentence present. Here the title already carried both, so
       * reusing it read "TikTok — token expired · The TikTok token expired and
       * the rotating refresh failed — publishing to TikTok is stopped": the
       * platform three times and the state twice, spending the whole line on
       * repetition instead of on what it means for the user.
       */
      detailKey:
        c.status === 'expired'
          ? 'alert.conn.expiredDetail'
          : c.appConfigured
            ? 'alert.conn.notConnectedDetail'
            : 'alert.conn.noAppDetail',
      params: { name: PLATFORM_KEY[c.platform], ...(c.blockedBy.reasonParams ?? {}) },
      fixHref: c.blockedBy.fixHref,
      fixLabelKey: c.blockedBy.fixLabelKey as MessageKey,
    });
  }

  for (const h of input.connections.health) {
    if (!h.urgent || h.connection.blockedBy !== null || h.hoursLeft === null) continue;
    out.push({
      id: `expiry-${h.connection.platform}`,
      tone: 'warning',
      titleKey: 'alert.expiry.title',
      detailKey: h.willAutoRenew ? 'alert.expiry.auto' : 'alert.expiry.manual',
      params: {
        name: PLATFORM_KEY[h.connection.platform],
        n: h.willAutoRenew ? Math.round(h.hoursLeft) : Math.round(h.hoursLeft / 24),
      },
      fixHref: '/connections',
      fixLabelKey: 'action.openConnections',
    });
  }

  if (!input.automation.online) {
    out.push({
      id: 'n8n-offline',
      tone: 'critical',
      titleKey: 'alert.n8n.title',
      detailKey: 'alert.n8n.detail',
      fixHref: '/connections',
      fixLabelKey: 'action.openConnections',
    });
  }

  if (input.sources.failed.length > 0) {
    const first = input.sources.failed[0] as SourceVideo;
    out.push({
      id: 'source-failed',
      tone: 'warning',
      titleKey: 'alert.source.title',
      detailKey: 'alert.noMessage',
      params: { n: input.sources.failed.length },
      // the worker's own words — a translated error cannot be searched for
      detailRaw: first.error ?? undefined,
      fixHref: '/studio',
      fixLabelKey: 'action.openStudio',
    });
  }

  for (const s of input.sources.staleClaims) {
    out.push({
      id: `claim-${s.id}`,
      tone: 'warning',
      titleKey: 'alert.claim.title',
      detailKey: 'alert.claim.detail',
      params: { title: s.title, n: Math.round(hoursSince(s.claimedAt as string)) },
      fixHref: '/studio',
      fixLabelKey: 'action.openStudio',
    });
  }

  if (input.reconciler.length > 0) {
    const first = input.reconciler[0] as StuckPublish;
    out.push({
      id: 'stuck-publish',
      tone: 'warning',
      titleKey: 'alert.stuck.title',
      detailKey: 'alert.stuck.detail',
      params: {
        n: input.reconciler.length,
        held: first.minutesHeld,
        expected: Math.round(first.expectedSec / 60),
      },
      fixHref: '/pipeline',
      fixLabelKey: 'action.openPipeline',
    });
  }

  if (input.publishing.overdue.length > 0) {
    out.push({
      id: 'overdue',
      tone: 'warning',
      titleKey: 'alert.overdue.title',
      detailKey: 'alert.overdue.detail',
      params: { n: input.publishing.overdue.length },
      fixHref: '/calendar',
      fixLabelKey: 'action.openCalendar',
    });
  }

  if (input.publishing.failedPosts.length > 0) {
    const first = input.publishing.failedPosts[0] as Post;
    out.push({
      id: 'post-failed',
      tone: 'critical',
      titleKey: 'alert.postFailed.title',
      detailKey: 'alert.noMessage',
      params: { name: PLATFORM_KEY[first.platform] },
      detailRaw: first.error ?? undefined,
      fixHref: '/pipeline',
      fixLabelKey: 'action.retry',
    });
  }

  return out;
}

/* ── opportunities (R5) ──────────────────────────────────────────────────── */

export type OpportunityBucket = 'revenue' | 'risk' | 'efficiency';
export type Impact = 'high' | 'medium' | 'low';

/** same rule as the alerts: keys and parameters, never sentences */
export type Opportunity = {
  id: string;
  bucket: OpportunityBucket;
  titleKey: MessageKey;
  whyKey: MessageKey;
  actionKey: MessageKey;
  params?: Params;
  href: string;
  impact: Impact;
};

export const BUCKET_KEY: Record<OpportunityBucket, MessageKey> = {
  revenue: 'bucket.revenue',
  risk: 'bucket.risk',
  efficiency: 'bucket.efficiency',
};

export const IMPACT_KEY: Record<Impact, MessageKey> = {
  high: 'impact.high',
  medium: 'impact.medium',
  low: 'impact.low',
};

type RuleInput = {
  clips: ClipsView;
  publishing: PublishingView;
  connections: ConnectionsView;
  goals: GoalView[];
  bestTime: BestTimeView;
  sources: SourcesView;
  settings: StudioData['settings'];
  posts: Post[];
};

/**
 * Eight independent rules. Each reads the data and either fires or does not —
 * none of them knows about the others, and none of them is an authored card.
 * That is the whole difference between a recommendations panel and a list
 * somebody wrote once and forgot to update.
 */
export const OPPORTUNITY_RULES: ((i: RuleInput) => Opportunity | null)[] = [
  // 1 — approved work sitting unpublished
  ({ clips }) => {
    const n = clips.counts.approved;
    if (n < 3) return null;
    return {
      id: 'op-backlog',
      bucket: 'revenue',
      titleKey: 'op.backlog.title',
      whyKey: 'op.backlog.why',
      actionKey: 'op.backlog.do',
      params: { n },
      href: '/pipeline',
      impact: 'high',
    };
  },

  // 2 — high-scoring drafts nobody reviewed
  ({ clips }) => {
    const n = clips.readyHighScore.filter((c) => c.status === 'draft').length;
    if (n === 0) return null;
    return {
      id: 'op-highscore',
      bucket: 'revenue',
      titleKey: 'op.highscore.title',
      whyKey: 'op.highscore.why',
      actionKey: 'op.highscore.do',
      params: { n },
      href: '/pipeline',
      impact: 'high',
    };
  },

  // 3 — a token about to die with no automatic renewal
  ({ connections }) => {
    const at = connections.health.find((h) => !h.willAutoRenew && h.hoursLeft !== null && h.hoursLeft < 24 * 60);
    if (!at || at.hoursLeft === null) return null;
    return {
      id: 'op-token',
      bucket: 'risk',
      titleKey: 'op.token.title',
      whyKey: 'op.token.why',
      actionKey: 'op.token.do',
      params: { name: PLATFORM_KEY[at.connection.platform], n: Math.round(at.hoursLeft / 24) },
      href: '/connections',
      impact: 'high',
    };
  },

  // 4 — a platform that publishes with no measurement at all
  ({ connections }) => {
    const dark = connections.connected.filter((c) => capability(ANALYTICS_CAPABILITY[c.platform]).state === 'planned');
    if (dark.length === 0) return null;
    return {
      id: 'op-dark',
      bucket: 'efficiency',
      titleKey: 'op.dark.title',
      whyKey: 'op.dark.why',
      actionKey: 'op.dark.do',
      /* the list is assembled from keys, so the join happens after translation */
      params: { n: dark.length, list: dark.map((d) => PLATFORM_KEY[d.platform]).join('|') },
      href: '/tools',
      impact: 'medium',
    };
  },

  // 5 — publishing away from the measured best hour
  ({ bestTime, posts }) => {
    if (bestTime.isDefault || bestTime.top.length === 0) return null;
    const best = bestTime.top[0] as Slot;
    const recent = posts
      .filter((p) => p.status === 'published' && p.publishedAt !== null)
      .sort((a, b) => new Date(b.publishedAt as string).getTime() - new Date(a.publishedAt as string).getTime())
      .slice(0, 8);
    if (recent.length < 5) return null;
    const near = recent.filter((p) => Math.abs(hourIn(p.publishedAt as string) - best.hour) <= 1).length;
    if (near >= recent.length / 2) return null;
    return {
      id: 'op-timing',
      bucket: 'efficiency',
      titleKey: 'op.timing.title',
      whyKey: 'op.timing.why',
      actionKey: 'op.timing.do',
      params: { hour: `${String(best.hour).padStart(2, '0')}:00`, near, total: recent.length },
      href: '/calendar',
      impact: 'medium',
    };
  },

  // 6 — behind pace, on a period that still has time to recover
  ({ goals }) => {
    const behind = goals.find((g) => !g.ahead && g.daysLeft > 0);
    if (!behind) return null;
    return {
      id: 'op-pace',
      bucket: 'revenue',
      titleKey: 'op.pace.title',
      whyKey: 'op.pace.why',
      actionKey: 'op.pace.do',
      params: {
        label: behind.goal.labelKey,
        n: behind.expected - behind.achieved,
        elapsed: behind.elapsedPct,
        pct: behind.pct,
        days: behind.daysLeft,
      },
      href: '/goals',
      impact: 'high',
    };
  },

  // 7 — a source that produced fewer clips than the frozen rule promises
  ({ clips, sources }) => {
    const short = sources.done.filter((s) => clips.all.filter((c) => c.sourceId === s.id).length < 3);
    if (short.length === 0) return null;
    const first = short[0] as SourceVideo;
    return {
      id: 'op-short',
      bucket: 'efficiency',
      titleKey: 'op.short.title',
      whyKey: 'op.short.why',
      actionKey: 'op.short.do',
      params: { n: short.length, title: first.title },
      href: '/studio',
      impact: 'low',
    };
  },

  // 8 — a ceiling set far above the real rate
  ({ settings, publishing }) => {
    const perDay = publishing.trend.reduce((a, b) => a + b, 0) / 14;
    if (perDay === 0 || settings.dailyPostLimit < perDay * 3) return null;
    return {
      id: 'op-limit',
      bucket: 'efficiency',
      titleKey: 'op.limit.title',
      whyKey: 'op.limit.why',
      actionKey: 'op.limit.do',
      params: { limit: settings.dailyPostLimit, avg: perDay.toFixed(1) },
      href: '/settings',
      impact: 'low',
    };
  },
];

export function deriveOpportunities(input: RuleInput): Opportunity[] {
  return OPPORTUNITY_RULES.map((rule) => rule(input)).filter((x): x is Opportunity => x !== null);
}

/* ── the calendar ────────────────────────────────────────────────────────── */

export type CalendarEntry = {
  post: Post;
  clip: Clip | undefined;
  dayKey: string;
  overdue: boolean;
};

export function deriveCalendar(posts: Post[], clips: Clip[]): Map<string, CalendarEntry[]> {
  const byId = new Map(clips.map((c) => [c.id, c]));
  const out = new Map<string, CalendarEntry[]>();

  for (const post of posts) {
    const at = post.scheduledAt ?? post.publishedAt;
    if (at === null) continue;
    const dayKey = dayKeyIn(at);
    const entry: CalendarEntry = {
      post,
      clip: byId.get(post.clipId),
      dayKey,
      overdue: post.status === 'scheduled' && new Date(at).getTime() < nowInstant().getTime(),
    };
    const list = out.get(dayKey);
    if (list) list.push(entry);
    else out.set(dayKey, [entry]);
  }

  return out;
}

/* ── costs ───────────────────────────────────────────────────────────────── */

export function deriveCosts(data: StudioData) {
  const inUse = data.tools.filter((t) => t.inUse);
  const meteredUsd = data.usage.reduce((a, u) => a + Math.max(0, u.used - u.included) * u.unitCostUsd, 0);
  const fixedUsd = data.usage.filter((u) => u.included <= 1).reduce((a, u) => a + u.unitCostUsd * u.used, 0);

  return {
    inUse,
    floorUsd: inUse.reduce((a, t) => a + t.priceMinUsd, 0),
    ceilingUsd: inUse.reduce((a, t) => a + t.priceMaxUsd, 0),
    meteredUsd,
    fixedUsd,
    /** what this month actually costs, as against what the stack could cost */
    actualUsd: meteredUsd + fixedUsd,
    byCategory: [...new Set(data.tools.map((t) => t.category))].map((category) => ({
      category,
      tools: data.tools.filter((t) => t.category === category),
    })),
  };
}

/* ── the hero (R6) ───────────────────────────────────────────────────────── */

export type HeroState = 'setup' | 'alert' | 'live';

/**
 * A workspace with no data is not a workspace full of zeroes. Rendering an empty
 * dashboard as a grid of `0`s tells a new owner the product is broken; the same
 * screen has to say what to do first instead.
 */
export function heroStateFor(input: { firstRun: boolean; alerts: Alert[] }): HeroState {
  if (input.firstRun) return 'setup';
  return input.alerts.length > 0 ? 'alert' : 'live';
}

/* ── everything, once ────────────────────────────────────────────────────── */

export type StudioView = ReturnType<typeof deriveStudio>;

export function deriveStudio(data: StudioData, options: { firstRun: boolean; panelOpen: boolean }) {
  const sources = deriveSources(data.sources);
  const clips = deriveClips(data.clips);
  const publishing = derivePublishing(data.clips, data.posts);
  const connections = deriveConnections(data.connections);
  const automation = deriveAutomation(data.n8n);
  const activity = deriveRuns(data.runs, options.panelOpen);
  const reconciler = deriveReconciler(data.clips);
  const bestTime = deriveBestTime(data.posts);
  const goals = deriveGoals(data.goals, data.clips, data.posts);
  const calendar = deriveCalendar(data.posts, data.clips);
  const costs = deriveCosts(data);
  const kpiSeries = deriveKpiSeries(data);

  const alerts = deriveAlerts({ connections, automation, sources, publishing, reconciler });

  const opportunities = deriveOpportunities({
    clips,
    publishing,
    connections,
    goals,
    bestTime,
    sources,
    settings: data.settings,
    posts: data.posts,
  });

  return {
    data,
    sources,
    clips,
    publishing,
    connections,
    automation,
    activity,
    reconciler,
    bestTime,
    goals,
    calendar,
    costs,
    kpiSeries,
    alerts,
    opportunities,
    todayCount: publishedToday(data.posts),
    hero: heroStateFor({ firstRun: options.firstRun, alerts }),
  };
}

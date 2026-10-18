/**
 * Supabase rows → the `StudioData` contract in `@/lib/types`.
 *
 * This module is the seam the transplanted design system needed and did not have.
 * `derive.ts` is 1100 lines of pure rules — KPIs, alerts, the opportunity engine,
 * goal pace — and it is entirely data-source agnostic. The only thing tying it to
 * invented numbers was `_demo/seed.ts`. This file replaces the seed with the real
 * database, so every card in the product reads the same derivation the design was
 * built against, on live rows.
 *
 * Three rules, and they are the whole design of this file:
 *
 *  1. **A column the database does not have becomes `null` / `false` / `[]` —
 *     never a plausible-looking number.** Several contract fields have no home in
 *     the schema yet (`sources.width`, `clips.hasCaptions`, `tools.inUse`). They
 *     are marked ▲ATTN below and are what migration `0010` exists to fill. A
 *     sentinel that renders as data is worse than an empty state, because the
 *     reader cannot tell it is a placeholder.
 *
 *  2. **A row that cannot satisfy the contract is dropped AND counted.** Zod is
 *     the gate, not a suggestion, so a malformed row can never reach a rule. But
 *     a silent drop is the failure mode this project has been bitten by before
 *     (the pipeline's silent-success bug), so every mapper returns how many rows
 *     it discarded and the loader surfaces the total — §1 fail loudly.
 *
 *  3. **Nothing here does I/O.** Pure functions over plain rows, so the mapping
 *     is testable without a database and the async work stays in `load.ts`.
 *
 * Row types are declared locally rather than imported from the generated
 * `Database` types on purpose: this module must state exactly which columns it
 * depends on, and a generated type would silently widen that set.
 */

import type { PlatformStatus } from '@/lib/platforms/types';
import { SERIES_HEX } from '@/lib/series';
import {
  PLATFORMS,
  TIERS,
  type Tier,
  clipSchema,
  connectionSchema,
  contentProfileSchema,
  costScenarioSchema,
  goalSchema,
  ideaSchema,
  memberSchema,
  planSchema,
  postSchema,
  runSchema,
  settingsSchema,
  sourceVideoSchema,
  toolSchema,
  usageLineSchema,
  type Clip,
  type Connection,
  type ContentProfile,
  type CostScenario,
  type Goal,
  type Idea,
  type Member,
  type Plan,
  type Platform,
  type Post,
  type Renewal,
  type Run,
  type Settings,
  type SourceVideo,
  type Tool,
  type UsageLine,
} from '@/lib/types';

/** what a mapper hands back: the rows that passed, and how many did not */
export type Mapped<T> = { rows: T[]; dropped: number };

/**
 * Parse each row through its schema, keeping the survivors and counting the rest.
 *
 * `safeParse` per row rather than `array().parse` on the whole set: one bad clip
 * must not blank the dashboard. The alternative — coercing the row until it fits
 * — is how a `0` that means "malformed" ends up indistinguishable from a `0` that
 * means zero.
 */
function collect<T>(rows: unknown[], parse: (v: unknown) => { success: boolean; data?: T }): Mapped<T> {
  const out: T[] = [];
  let dropped = 0;
  for (const row of rows) {
    const r = parse(row);
    if (r.success && r.data !== undefined) out.push(r.data);
    else dropped++;
  }
  return { rows: out, dropped };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown, fallback: number): number => {
  // Postgres `numeric` arrives as a string over the wire, not a number.
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const nullableNum = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const iso = (v: unknown, fallback: string): string =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback;
const nullableIso = (v: unknown): string | null =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
const strArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * A stable decorative hue per source, hashed from its id.
 *
 * The contract carries `tint` because the studio poster and the hero's parallax
 * layer need a colour per source. It is decoration keyed to identity — not a
 * measurement — so it is derived rather than stored, and it is drawn from the
 * existing five categorical slots so no new colour enters the system outside the
 * token block (design contract, iron rules).
 */
export function tintFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  const slot = ((Math.abs(h) % 5) + 1) as 1 | 2 | 3 | 4 | 5;
  return SERIES_HEX[slot];
}

/* ════════════════════════════════════════════════════════════════════════════
   sources
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * The pipeline writes `new` on insert and then `processing` / `done` / `error`.
 * The contract's vocabulary starts at `queued`, so `new` folds into it: a row
 * that exists but has not been claimed is queued, which is what the word means.
 */
const SOURCE_STATUS: Record<string, SourceVideo['status']> = {
  new: 'queued',
  queued: 'queued',
  pending: 'queued',
  processing: 'processing',
  downloading: 'processing',
  clipping: 'processing',
  done: 'done',
  processed: 'done',
  error: 'error',
  failed: 'error',
};

export type SourceRow = {
  id: string;
  platform_video_id: string | null;
  title: string | null;
  url: string | null;
  duration_s: number | null;
  status: string | null;
  created_at: string;
  // Added by migration 0010. Absent before it is applied, hence the `?? null`
  // reads below rather than a required field.
  width?: number | null;
  height?: number | null;
  claimed_at?: string | null;
  error?: string | null;
};

export function mapSources(rows: SourceRow[]): Mapped<SourceVideo> {
  return collect(
    rows.map((r) => ({
      id: r.id,
      platformVideoId: str(r.platform_video_id),
      title: str(r.title) || 'Untitled',
      url: str(r.url),
      durationSec: Math.max(1, Math.round(num(r.duration_s, 0))),
      // `deriveQuality` reads the true source frame and already treats null as
      // "unknown" rather than guessing 1080p — so an un-migrated database reports
      // honestly instead of claiming a resolution.
      width: nullableNum(r.width),
      height: nullableNum(r.height),
      status: SOURCE_STATUS[str(r.status)] ?? 'queued',
      claimedAt: nullableIso(r.claimed_at),
      error: r.error ?? null,
      createdAt: iso(r.created_at, new Date(0).toISOString()),
      tint: tintFor(r.id),
    })),
    (v) => sourceVideoSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   clips
   ══════════════════════════════════════════════════════════════════════════ */

export type ClipRow = {
  id: string;
  source_video_id: string | null;
  title: string | null;
  caption: string | null;
  hashtags: unknown;
  start_s: number | null;
  end_s: number | null;
  virality_score: number | null;
  status: string | null;
  storage_path: string | null;
  vertical_path: string | null;
  thumb_storage_path: string | null;
  thumb_path: string | null;
  created_at: string;
  updated_at: string | null;
  // Added by migration 0010; absent before it is applied.
  has_captions?: boolean | null;
  publishing_since?: string | null;
};

/**
 * @param signedThumbnails object key → short-lived signed URL, minted by the
 * loader. Absent keys are normal: the media bucket is private and the loader only
 * signs a bounded newest-first window, so an older clip falls back to the design's
 * tinted preview frame instead of a broken image.
 */
export function mapClips(rows: ClipRow[], signedThumbnails?: Map<string, string>): Mapped<Clip> {
  return collect(
    rows.map((r) => {
      const createdAt = iso(r.created_at, new Date(0).toISOString());
      const thumbKey = r.thumb_storage_path ?? r.thumb_path ?? null;
      return {
        thumbnailUrl: thumbKey ? (signedThumbnails?.get(thumbKey) ?? null) : null,
        id: r.id,
        sourceId: str(r.source_video_id),
        title: str(r.title) || str(r.caption).slice(0, 80) || 'Clip',
        caption: str(r.caption),
        hashtags: strArray(r.hashtags),
        startSec: Math.max(0, num(r.start_s, 0)),
        endSec: num(r.end_s, 0),
        viralityScore: Math.min(100, Math.max(0, num(r.virality_score, 0))),
        status: str(r.status),
        // 0006 added `storage_path`/`thumb_storage_path` alongside 0001's
        // `vertical_path`/`thumb_path`; rows exist under both spellings.
        storageKey: r.storage_path ?? r.vertical_path ?? null,
        hasThumbnail: thumbKey !== null,
        // Claiming burnt-in captions that are not there is a lie the owner would
        // only discover after publishing, so the default is false, not true.
        hasCaptions: r.has_captions ?? false,
        createdAt,
        updatedAt: iso(r.updated_at, createdAt),
        // `deriveReconciler` reads this to find clips stuck mid-publish. Null is
        // the safe direction: it reports none rather than fabricating a stuck clip.
        publishingSince: nullableIso(r.publishing_since),
      };
    }),
    // The schema refines `endSec > startSec`. A clip whose window is inverted or
    // unset cannot be trimmed, previewed or published, so it is dropped and
    // counted rather than shown with a negative duration.
    (v) => clipSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   posts + metrics
   ══════════════════════════════════════════════════════════════════════════ */

export type PostRow = {
  id: string;
  clip_id: string | null;
  platform: string | null;
  title: string | null;
  hashtags: unknown;
  scheduled_at: string | null;
  published_at: string | null;
  status: string | null;
  external_post_id: string | null;
  error: string | null;
};

/** newest metrics row per post — platform counts, or null where none was captured */
export type MetricRow = {
  post_id: string | null;
  captured_at: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
};

export function latestMetricByPost(rows: MetricRow[]): Map<string, MetricRow> {
  const byPost = new Map<string, MetricRow>();
  for (const m of rows) {
    if (!m.post_id) continue;
    const prev = byPost.get(m.post_id);
    if (!prev || m.captured_at > prev.captured_at) byPost.set(m.post_id, m);
  }
  return byPost;
}

export function mapPosts(rows: PostRow[], metrics: Map<string, MetricRow>): Mapped<Post> {
  return collect(
    rows.map((r) => {
      const m = metrics.get(r.id);
      return {
        id: r.id,
        clipId: str(r.clip_id),
        platform: str(r.platform),
        title: r.title ?? null,
        hashtags: strArray(r.hashtags),
        scheduledAt: nullableIso(r.scheduled_at),
        publishedAt: nullableIso(r.published_at),
        status: str(r.status),
        externalPostId: r.external_post_id ?? null,
        error: r.error ?? null,
        // Absent metrics stay null, never 0. `deriveBestTime` counts non-null
        // samples against a floor before it will claim a best hour — a zero
        // would pass that floor and produce a confident answer from no data.
        views: m ? nullableNum(m.views) : null,
        likes: m ? nullableNum(m.likes) : null,
        comments: m ? nullableNum(m.comments) : null,
      };
    }),
    (v) => postSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   connections
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * How each platform's token stays alive — from `docs/OAUTH_REFERENCE.md`, not
 * guessed. The three kinds fail differently and the UI must not flatten them:
 * TikTok and Snapchat rotate their refresh token on use, Google issues one that
 * does not rotate, and Meta has no refresh token at all — a Facebook or
 * Instagram connection simply dies at sixty days and must be re-authorised.
 */
export const RENEWAL: Record<Platform, Renewal> = {
  youtube: 'fixed',
  tiktok: 'rotating',
  facebook: 'manual-only',
  instagram: 'manual-only',
  snapchat: 'rotating',
};

/**
 * Always exactly five connections — the contract enforces `.length(5)` because
 * the platforms card, the publish sheet and the connections page all count
 * against the same denominator. A platform with no token is not missing from the
 * product; it is disconnected, and it says so with a route to the fix.
 *
 * ## ⚠️ The vault is the ONLY authority on "is this connected"
 *
 * This used to read the `platform_accounts` table — and **nothing has ever
 * written that table.** The connections page knew, and said so in a comment, and
 * worked around it by reading the vault directly; every *other* surface believed
 * the table. So the overview, the hero's alert list, the platforms card and the
 * publish sheet all reported five disconnected platforms to an owner who had
 * TikTok, YouTube and Facebook connected and publishing. The product was
 * arguing with itself about its own state, and the half that was wrong was the
 * half on the front page.
 *
 * `getPlatformStatuses()` computes this from the encrypted vault's key *names*
 * and non-secret `meta` — the same call the connections page makes — so there is
 * now one answer. Do not reintroduce a second source: if a `platform_accounts`
 * row is ever wanted (for history, say), it must be written **from** the vault,
 * never read as a competing truth.
 *
 * `appConfigured` is also vault-derived and passed in; this function stays pure.
 */
export function mapConnections(
  statuses: PlatformStatus[],
  appConfigured: Record<Platform, boolean>,
): Mapped<Connection> {
  const byPlatform = new Map<string, PlatformStatus>(statuses.map((s) => [s.id, s]));

  return collect(
    PLATFORMS.map((platform) => {
      /* A platform the vault never reported is disconnected with no token — the
         same state as one whose row is absent, which is what it is. */
      const s = byPlatform.get(platform);
      const connected = s?.state === 'connected';
      const expired = s?.reason === 'expired';
      const status: Connection['status'] = connected ? 'connected' : expired ? 'expired' : 'disconnected';
      const name = `platform.${platform}`;

      const blockedBy = connected
        ? null
        : expired
          ? { reasonKey: 'blk.expired', reasonParams: { name }, fixHref: '/connections', fixLabelKey: 'action.reconnect' }
          : appConfigured[platform]
            ? { reasonKey: 'blk.notConnected', reasonParams: { name }, fixHref: '/connections', fixLabelKey: 'action.connect' }
            : {
                reasonKey: 'blk.noAppCredentials',
                reasonParams: { name },
                fixHref: '/connections',
                fixLabelKey: 'action.enterCredentials',
              };

      return {
        platform,
        status,
        accountName: s?.accountName ?? null,
        connectedAt: nullableIso(s?.connectedAt),
        expiresAt: nullableIso(s?.expiresAt),
        renewal: RENEWAL[platform],
        appConfigured: appConfigured[platform],
        blockedBy,
      };
    }),
    (v) => connectionSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   runs — the n8n job log
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * `jobs.type` is free text written by the workflow. Anything unrecognised maps to
 * `produce`, the long-running kind, so an unknown job is shown with the most
 * generous expected duration rather than appearing stalled against a 20-second
 * bar.
 */
const RUN_KIND: Record<string, Run['kind']> = {
  produce: 'produce',
  clip: 'produce',
  clip_job: 'produce',
  download: 'produce',
  finder: 'finder',
  find: 'finder',
  discover: 'finder',
  publish: 'publish',
  post: 'publish',
};

const RUN_STATUS: Record<string, Run['status']> = {
  queued: 'running',
  running: 'running',
  publishing: 'running',
  done: 'done',
  success: 'done',
  succeeded: 'done',
  failed: 'failed',
  error: 'failed',
};

export type JobRow = {
  id: string;
  type: string | null;
  payload: unknown;
  status: string | null;
  logs: string | null;
  created_at: string;
};

export function mapRuns(rows: JobRow[]): Mapped<Run> {
  return collect(
    rows.map((r) => {
      const payload = (r.payload ?? {}) as Record<string, unknown>;
      const subject = str(payload.title) || str(payload.url) || str(payload.clipId) || str(r.type) || '—';
      return {
        id: r.id,
        kind: RUN_KIND[str(r.type)] ?? 'produce',
        subject,
        startedAt: iso(r.created_at, new Date(0).toISOString()),
        status: RUN_STATUS[str(r.status)] ?? 'running',
        // The platform's own words, never a generic string — and null when the
        // job recorded nothing, so the activity panel shows no message rather
        // than inventing one.
        message: r.logs ?? null,
      };
    }),
    (v) => runSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   ideas
   ══════════════════════════════════════════════════════════════════════════ */

export type IdeaRow = {
  id: string;
  title: string | null;
  tag: string | null;
  summary: string | null;
  benefit: string | null;
  timing: string | null;
  cost_low: number | null;
  cost_high: number | null;
};

export type IdeaPlatformRow = { idea_id: string | null; platform: string | null; details: unknown };

/**
 * An idea needs at least one platform to be actionable, and the contract says so
 * (`.min(1)`). Ideas with no `idea_platforms` rows are dropped and counted rather
 * than shown as a card whose only action leads nowhere.
 */
export function mapIdeas(rows: IdeaRow[], platformRows: IdeaPlatformRow[]): Mapped<Idea> {
  const byIdea = new Map<string, IdeaPlatformRow[]>();
  for (const p of platformRows) {
    if (!p.idea_id) continue;
    byIdea.set(p.idea_id, [...(byIdea.get(p.idea_id) ?? []), p]);
  }

  return collect(
    rows.map((r) => ({
      id: r.id,
      title: str(r.title),
      hook: str(r.tag),
      summary: str(r.summary),
      benefit: str(r.benefit),
      bestWindow: str(r.timing),
      costMinUsd: Math.max(0, num(r.cost_low, 0)),
      costMaxUsd: Math.max(0, num(r.cost_high, 0)),
      platforms: (byIdea.get(r.id) ?? []).map((p) => {
        const d = (p.details ?? {}) as Record<string, unknown>;
        return {
          platform: str(p.platform),
          format: str(d.format) || 'reel',
          lengthSec: Math.max(1, Math.round(num(d.lengthSec ?? d.length_s, 60))),
          share: Math.min(100, Math.max(0, num(d.share, 0))),
          bestHour: Math.min(23, Math.max(0, Math.round(num(d.bestHour ?? d.best_hour, 20)))),
        };
      }),
    })),
    (v) => ideaSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   tools + cost scenarios
   ══════════════════════════════════════════════════════════════════════════ */

export type ToolRow = {
  id: string;
  name: string | null;
  category: string | null;
  purpose: string | null;
  when_needed: string | null;
  price_low: number | null;
  price_high: number | null;
  unit: string | null;
  note: string | null;
  url: string | null;
  alts: unknown;
  in_use: boolean | null;
};

export function mapTools(rows: ToolRow[]): Mapped<Tool> {
  return collect(
    rows.map((r) => ({
      id: r.id,
      name: str(r.name),
      category: str(r.category) || 'Uncategorized',
      purpose: str(r.purpose),
      whenNeeded: str(r.when_needed),
      priceMinUsd: Math.max(0, num(r.price_low, 0)),
      priceMaxUsd: Math.max(0, num(r.price_high, 0)),
      unit: str(r.unit) || 'monthly',
      note: r.note ?? null,
      url: r.url ?? null,
      alternatives: strArray(r.alts),
      // ▲ATTN `in_use` is added by migration 0010. Until it is applied the column
      // is absent and this reads false for every tool, which makes `deriveCosts`
      // report an empty stack — and the cost card renders its EMPTY state rather
      // than a wall of $0. That is the intended behaviour, not a bug: the design
      // contract's own rule is that a workspace with no data is never a grid of
      // zeroes.
      inUse: r.in_use ?? false,
    })),
    (v) => toolSchema.safeParse(v),
  );
}

export type ScenarioRow = {
  id: string;
  name: string | null;
  description: string | null;
  low: number | null;
  high: number | null;
  items: unknown;
};

export function mapScenarios(rows: ScenarioRow[]): Mapped<CostScenario> {
  return collect(
    rows.map((r) => ({
      id: r.id,
      name: str(r.name),
      blurb: str(r.description),
      // The table stores a low/high band; the contract carries one number. The
      // ceiling is the honest single figure — a budget is set against the worst
      // case, and quoting the floor would understate every scenario.
      monthlyUsd: Math.max(0, num(r.high, num(r.low, 0))),
      toolIds: strArray(r.items),
    })),
    (v) => costScenarioSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   content profile + settings — single rows, so they fall back rather than drop
   ══════════════════════════════════════════════════════════════════════════ */

export type ProfileRow = {
  niche: string | null;
  content_description: string | null;
  main_goal: string | null;
  target_audience: string | null;
  budget_monthly: number | null;
  device: string | null;
  current_plan: string | null;
  languages: string | null;
  tone: string | null;
  posting_frequency: string | null;
  notes: string | null;
};

/** posting_frequency is free text ("3 times a week") — take the first integer */
function cadenceFrom(text: string): number {
  const m = text.match(/\d+/);
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 1;
}

/**
 * The profile is a single row the contract requires to exist, so an absent or
 * unparseable row becomes an EMPTY profile — blank strings — not a plausible
 * fictional one. Blank reads as "not filled in yet" on the profile page, which
 * is true; invented answers would be fed to the AI prompt as if the owner had
 * written them.
 */
export function mapProfile(row: ProfileRow | null): ContentProfile {
  const languages = str(row?.languages)
    .split(/[,،]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const candidate = {
    domain: str(row?.niche),
    description: str(row?.content_description),
    mainGoal: str(row?.main_goal),
    audience: str(row?.target_audience),
    monthlyBudgetUsd: Math.max(0, num(row?.budget_monthly, 0)),
    device: str(row?.device),
    plan: str(row?.current_plan),
    languages: languages.length > 0 ? languages : ['en'],
    tone: str(row?.tone),
    cadencePerWeek: cadenceFrom(str(row?.posting_frequency)),
    notes: str(row?.notes),
  };

  const parsed = contentProfileSchema.safeParse(candidate);
  return parsed.success ? parsed.data : contentProfileSchema.parse({ ...candidate, languages: ['en'], cadencePerWeek: 1 });
}

export type SettingsRow = {
  automation_level: string | null;
  daily_post_limit: number | null;
  default_platforms: unknown;
  timezone: string | null;
  ai_primary_provider: string | null;
  ai_fallback_provider: string | null;
  require_publish_confirmation: boolean | null;
  /** added by migration 0011; absent before it is applied */
  allow_publish_without_review?: boolean | null;
  /** added by migration 0012; absent before it is applied */
  tier?: string | null;
};

/**
 * Settings drive the publish guard, so the fallbacks are the SAFE end of each
 * switch, matching the column defaults in `0001_schema.sql`: manual automation,
 * confirmation required. A missing settings row must never read as "auto-publish,
 * no confirmation".
 */
export function mapSettings(row: SettingsRow | null): Settings {
  const platforms = strArray(row?.default_platforms).filter((p): p is Platform =>
    (PLATFORMS as readonly string[]).includes(p),
  );

  const candidate = {
    automationLevel: str(row?.automation_level) || 'manual',
    dailyPostLimit: Math.max(1, Math.round(num(row?.daily_post_limit, 5))),
    defaultPlatforms: platforms,
    timezone: str(row?.timezone) || 'Africa/Cairo',
    aiPrimary: str(row?.ai_primary_provider) || 'gemini',
    aiFallback: str(row?.ai_fallback_provider) || 'gemini',
    requirePublishConfirmation: row?.require_publish_confirmation ?? true,
    // Both fallbacks are the STRICT end: an absent row, or a database that has not
    // run migration 0011 yet, must never read as "publish anything without review".
    allowPublishWithoutReview: row?.allow_publish_without_review ?? false,
    // `free` for anything unrecognised, including a database still on 0011.
    // Showing an owner a paid tier they never bought is the worse failure.
    tier: (TIERS as readonly string[]).includes(str(row?.tier)) ? (str(row?.tier) as Tier) : 'free',
  };

  const parsed = settingsSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  return settingsSchema.parse({
    automationLevel: 'manual',
    dailyPostLimit: 5,
    defaultPlatforms: [],
    timezone: 'Africa/Cairo',
    aiPrimary: 'gemini',
    aiFallback: 'gemini',
    requirePublishConfirmation: true,
    allowPublishWithoutReview: false,
    tier: 'free',
  });
}

/* ════════════════════════════════════════════════════════════════════════════
   members
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * The shape `loadRoster` returns, restated structurally.
 *
 * It is not imported from `lib/org/roster` on purpose: that module carries
 * `import 'server-only'`, and `map.ts` is a pure mapping layer that must stay
 * free of runtime dependencies so it can be unit-tested without a database.
 */
export type MemberRow = {
  userId: string;
  name: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  role: string;
  joinedAt: string | null;
};

export function mapMembers(rows: MemberRow[]): Mapped<Member> {
  return collect(
    rows.map((r) => ({
      id: r.userId,
      name: str(r.name) || str(r.email) || 'Member',
      email: str(r.email),
      handle: r.handle,
      avatarUrl: r.avatarUrl,
      role: r.role,
      joinedAt: iso(r.joinedAt, new Date(0).toISOString()),
    })),
    // `email` is `.email()` in the contract, so a member whose profile carries no
    // address is dropped and counted. They cannot be mentioned or notified.
    (v) => memberSchema.safeParse(v),
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   goals · plans · usage — tables introduced by migration 0010
   ══════════════════════════════════════════════════════════════════════════ */

export type GoalRow = {
  id: string;
  period: string | null;
  label_key: string | null;
  target: number | null;
  starts_at: string;
  ends_at: string;
};

export function mapGoals(rows: GoalRow[]): Mapped<Goal> {
  return collect(
    rows.map((r) => ({
      id: r.id,
      period: str(r.period),
      labelKey: str(r.label_key),
      target: Math.round(num(r.target, 0)),
      startsAt: iso(r.starts_at, new Date(0).toISOString()),
      endsAt: iso(r.ends_at, new Date(0).toISOString()),
    })),
    (v) => goalSchema.safeParse(v),
  );
}

export type PlanRow = {
  id: string;
  title: string | null;
  based_on: string | null;
  horizon: string | null;
  budget_usd: number | null;
  steps: unknown;
};

export function mapPlans(rows: PlanRow[]): Mapped<Plan> {
  return collect(
    rows.map((r) => ({
      id: r.id,
      title: str(r.title),
      basedOn: str(r.based_on),
      horizon: str(r.horizon),
      budgetUsd: Math.max(0, num(r.budget_usd, 0)),
      steps: Array.isArray(r.steps)
        ? r.steps
            .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
            .map((s) => ({ label: str(s.label), done: s.done === true }))
        : [],
    })),
    (v) => planSchema.safeParse(v),
  );
}

export type UsageRow = {
  id: string;
  label: string | null;
  vendor: string | null;
  used: number | null;
  included: number | null;
  unit: string | null;
  unit_cost_usd: number | null;
};

export function mapUsage(rows: UsageRow[]): Mapped<UsageLine> {
  return collect(
    rows.map((r) => ({
      id: r.id,
      label: str(r.label),
      vendor: str(r.vendor),
      used: Math.max(0, num(r.used, 0)),
      included: Math.max(0, num(r.included, 0)),
      unit: str(r.unit),
      unitCostUsd: Math.max(0, num(r.unit_cost_usd, 0)),
    })),
    (v) => usageLineSchema.safeParse(v),
  );
}

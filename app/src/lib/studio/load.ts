/**
 * The real `StudioData` loader — SERVER ONLY.
 *
 * One function, called once per dashboard request, that assembles every
 * collection `derive.ts` reads and hands back a value the contract has already
 * validated. It replaces `_demo/seed.ts`: same shape, live rows.
 *
 * Design notes worth knowing before editing:
 *
 *  · **One round trip per table, all in flight together.** Thirteen queries in a
 *    single `Promise.all` rather than a chain — the dashboard is `force-dynamic`,
 *    so this runs on every navigation and a serial chain would add up.
 *
 *  · **`select('*')` on purpose, not laziness.** Several tables are mid-migration:
 *    `clips` carries both 0001's `vertical_path` and 0006's `storage_path`, and
 *    `tools.in_use` does not exist until `0010`. Naming a column PostgREST cannot
 *    find fails the WHOLE query, so the columns are read off the row object and
 *    the zod parse in `map.ts` is the gate instead. The `as unknown as Row[]` casts
 *    below are therefore safe by construction: nothing reaches a rule without
 *    passing its schema first.
 *
 *  · **A table that does not exist yet is a degraded read, not a crash.**
 *    `goals`, `plans` and `usage_lines` arrive with migration `0010`. Until an
 *    owner applies it the queries fail with an undefined-table code, which is
 *    caught, recorded in `degraded`, and returned as an empty collection — so the
 *    cards render their real empty states. Every OTHER error still throws (§1
 *    fail loudly): a broken `clips` read must not look like an empty pipeline.
 *
 *  · **Nothing here invents a number.** See the ▲ATTN markers in `map.ts` for the
 *    fields the schema does not have a column for.
 */

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { loadRoster } from '@/lib/org/roster';
import { getObjectStore } from '@/lib/storage/object-store';
import { getPlatformStatuses } from '@/lib/platforms/status';
import { listSecretKeys } from '@/lib/secrets';
import { studioDataSchema, PLATFORMS, type Platform, type StudioData } from '@/lib/types';
import {
  latestMetricByPost,
  mapClips,
  mapConnections,
  mapGoals,
  mapIdeas,
  mapMembers,
  mapPlans,
  mapPosts,
  mapProfile,
  mapRuns,
  mapScenarios,
  mapSettings,
  mapSources,
  mapTools,
  mapUsage,
  type ClipRow,
  type GoalRow,
  type IdeaPlatformRow,
  type IdeaRow,
  type JobRow,
  type MemberRow,
  type MetricRow,
  type PlanRow,
  type PostRow,
  type ProfileRow,
  type ScenarioRow,
  type SettingsRow,
  type SourceRow,
  type ToolRow,
  type UsageRow,
} from '@/lib/studio/map';

/**
 * Row caps. The dashboard derives totals from rows rather than trusting stored
 * counters, which is what keeps the KPI, the platform table and the goal ring
 * from disagreeing — but it means an unbounded read would grow with the archive.
 * These ceilings are generous against real volume (~9 clips per source video) and
 * are ordered newest-first, so what falls off the end is the oldest history.
 */
const LIMITS = {
  sources: 200,
  clips: 800,
  posts: 1500,
  metrics: 3000,
  jobs: 60,
  ideas: 100,
  tools: 200,
} as const;

/**
 * How many clips get a signed poster URL, newest first.
 *
 * Clip media lives in a PRIVATE bucket, so a usable URL exists only for as long as
 * a signature does — it belongs to the request, not to the row. Signing all 800 on
 * every navigation would be waste (the Supabase Storage backend signs over the
 * network), so this covers roughly what any one screen can show and older cards
 * fall back to the design's tinted preview frame — a real state, not a broken
 * image. Raise it if a route ever renders more than this at once.
 */
const SIGN_LIMIT = 240;

/** How long a poster URL stays valid. Long enough to review, short enough to expire. */
const SIGN_TTL_SECONDS = 60 * 60;

/** Postgres / PostgREST codes that mean "this table or column is not there yet". */
const ABSENT_CODES = new Set(['42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205']);

type QueryResult = { data: unknown[] | null; error: { code?: string; message: string } | null };

/**
 * Run a read whose table may not exist yet.
 *
 * Only an absent table/column degrades to empty. Any other failure — permissions,
 * a broken connection, malformed SQL — rethrows, because "empty" and "unreadable"
 * must not look the same on screen.
 */
async function optional(name: string, run: () => PromiseLike<QueryResult>, degraded: string[]): Promise<unknown[]> {
  const { data, error } = await run();
  if (!error) return data ?? [];
  if (ABSENT_CODES.has(error.code ?? '')) {
    degraded.push(name);
    return [];
  }
  throw new Error(`loadStudioData: reading ${name} failed: ${error.message}`);
}

/** Run a read that must succeed. */
async function required(name: string, run: () => PromiseLike<QueryResult>): Promise<unknown[]> {
  const { data, error } = await run();
  if (error) throw new Error(`loadStudioData: reading ${name} failed: ${error.message}`);
  return data ?? [];
}

/**
 * Which platforms have had their app credentials entered once by the owner
 * (ADR-027). Read from the encrypted vault's key list — one query, no plaintext:
 * `listSecretKeys` returns key names only, never values.
 *
 * Instagram deliberately shares Facebook's `meta_app_id`: an Instagram connection
 * is provisioned from the Facebook one and has no credentials of its own (ADR-030).
 */
const APP_CREDENTIAL_KEY: Record<Platform, string> = {
  youtube: 'youtube_oauth_client_id',
  tiktok: 'tiktok_client_key',
  facebook: 'meta_app_id',
  instagram: 'meta_app_id',
  snapchat: 'snapchat_client_id',
};

async function readAppConfigured(orgId: string): Promise<Record<Platform, boolean>> {
  let present = new Set<string>();
  try {
    present = new Set((await listSecretKeys(orgId)).map((s) => s.key));
  } catch {
    // The vault is service-role only; if it is unreachable the honest answer is
    // "no credentials seen", which shows the enter-credentials blocker rather
    // than pretending a platform is ready to connect.
  }
  return Object.fromEntries(PLATFORMS.map((p) => [p, present.has(APP_CREDENTIAL_KEY[p])])) as Record<Platform, boolean>;
}

export type StudioLoad = {
  data: StudioData;
  /** rows discarded because they could not satisfy the contract — surfaced, never silent */
  dropped: number;
  /** collections that read empty because their table is not migrated yet */
  degraded: string[];
  /**
   * When this snapshot was taken.
   *
   * The whole product derives every relative label and every day bucket from ONE
   * instant so the server and client markup stay byte-identical (see `lib/now.ts`).
   * This is that instant, stamped where the data was actually read rather than
   * guessed at render time.
   */
  loadedAt: string;
};

export async function loadStudioData(orgId: string): Promise<StudioLoad> {
  const loadedAt = new Date().toISOString();
  const db = createSupabaseAdminClient();
  const degraded: string[] = [];
  const scoped = (table: string) => db.from(table).select('*').eq('org_id', orgId);

  const [
    sourceRows,
    clipRows,
    postRows,
    metricRows,
    platformStatuses,
    n8nRow,
    jobRows,
    ideaRows,
    ideaPlatformRows,
    toolRows,
    scenarioRows,
    profileRow,
    settingsRow,
    memberRows,
    goalRows,
    planRows,
    usageRows,
    appConfigured,
  ] = await Promise.all([
    required('source_videos', () => scoped('source_videos').order('created_at', { ascending: false }).limit(LIMITS.sources)),
    required('clips', () => scoped('clips').order('created_at', { ascending: false }).limit(LIMITS.clips)),
    required('posts', () => scoped('posts').order('created_at', { ascending: false }).limit(LIMITS.posts)),
    required('metrics', () => scoped('metrics').order('captured_at', { ascending: false }).limit(LIMITS.metrics)),
    /* ⚠️ The VAULT, not `platform_accounts`. That table has never been written by
       anything, so reading it reported five disconnected platforms to an owner
       with three live connections — and the connections page, which already read
       the vault, disagreed with the whole rest of the product. One authority. */
    getPlatformStatuses(orgId),
    db.from('n8n_connections').select('base_url, status, last_tested_at').eq('org_id', orgId).maybeSingle(),
    optional('jobs', () => scoped('jobs').order('created_at', { ascending: false }).limit(LIMITS.jobs), degraded),
    required('ideas', () => scoped('ideas').order('created_at', { ascending: false }).limit(LIMITS.ideas)),
    required('idea_platforms', () => scoped('idea_platforms')),
    required('tools', () => scoped('tools').limit(LIMITS.tools)),
    required('cost_scenarios', () => scoped('cost_scenarios')),
    db.from('content_profile').select('*').eq('org_id', orgId).maybeSingle(),
    db.from('settings').select('*').eq('org_id', orgId).maybeSingle(),
    /* NOT `scoped('profiles')`. A profile's `org_id` stopped being the tenancy in
       migration 0013 — it now means "this user's default workspace" — so reading
       profiles here would list someone in the agency they signed up under rather
       than the agency being viewed, and hide anyone invited in from elsewhere.
       `loadRoster` reads `memberships`, which is the roster. */
    loadRoster(orgId).then((r) => r.members),
    optional('goals', () => scoped('goals').order('starts_at', { ascending: true }), degraded),
    optional('plans', () => scoped('plans').order('created_at', { ascending: false }), degraded),
    optional('usage_lines', () => scoped('usage_lines').order('label', { ascending: true }), degraded),
    readAppConfigured(orgId),
  ]);

  const sources = mapSources(sourceRows as unknown as SourceRow[]);

  /**
   * Sign the newest posters so the cards show the real frame.
   *
   * Without this every clip card renders the design's tinted placeholder, which
   * looks like a product that lost its thumbnails. The rows arrive ordered
   * newest-first, so slicing takes the ones a screen is actually likely to show.
   */
  const clipRowsTyped = clipRows as unknown as ClipRow[];
  const thumbKeys = clipRowsTyped
    .slice(0, SIGN_LIMIT)
    .map((r) => r.thumb_storage_path ?? r.thumb_path)
    .filter((k): k is string => typeof k === 'string' && k.length > 0);

  const signedThumbnails = thumbKeys.length
    ? await getObjectStore().presignGet(thumbKeys, SIGN_TTL_SECONDS)
    : new Map<string, string>();

  const clips = mapClips(clipRowsTyped, signedThumbnails);
  const posts = mapPosts(
    postRows as unknown as PostRow[],
    latestMetricByPost(metricRows as unknown as MetricRow[]),
  );
  const connections = mapConnections(platformStatuses, appConfigured);
  const runs = mapRuns(jobRows as unknown as JobRow[]);
  const ideas = mapIdeas(ideaRows as unknown as IdeaRow[], ideaPlatformRows as unknown as IdeaPlatformRow[]);
  const tools = mapTools(toolRows as unknown as ToolRow[]);
  const scenarios = mapScenarios(scenarioRows as unknown as ScenarioRow[]);
  const members = mapMembers(memberRows satisfies MemberRow[]);
  const goals = mapGoals(goalRows as unknown as GoalRow[]);
  const plans = mapPlans(planRows as unknown as PlanRow[]);
  const usage = mapUsage(usageRows as unknown as UsageRow[]);

  const candidate: StudioData = {
    sources: sources.rows,
    clips: clips.rows,
    posts: posts.rows,
    connections: connections.rows,
    n8n: deriveN8n(n8nRow.data as N8nRow | null, jobRows as unknown as JobRow[]),
    runs: runs.rows,
    ideas: ideas.rows,
    tools: tools.rows,
    scenarios: scenarios.rows,
    profile: mapProfile(profileRow.data as ProfileRow | null),
    settings: mapSettings(settingsRow.data as SettingsRow | null),
    members: members.rows,
    goals: goals.rows,
    plans: plans.rows,
    usage: usage.rows,
  };

  const dropped =
    sources.dropped +
    clips.dropped +
    posts.dropped +
    connections.dropped +
    runs.dropped +
    ideas.dropped +
    tools.dropped +
    scenarios.dropped +
    members.dropped +
    goals.dropped +
    plans.dropped +
    usage.dropped;

  /**
   * The final gate. Individual rows were already parsed, so this can only fail on
   * a whole-collection invariant — in practice the `connections.length(5)` rule.
   * It throws rather than coercing: a dashboard rendering against a shape the
   * rules were not written for is worse than a dashboard that says it is broken.
   */
  return { data: studioDataSchema.parse(candidate), dropped, degraded, loadedAt };
}

/* ════════════════════════════════════════════════════════════════════════════
   the automation spine
   ══════════════════════════════════════════════════════════════════════════ */

type N8nRow = { base_url: string | null; status: string | null; last_tested_at: string | null };

/**
 * n8n's health, read from local rows rather than by calling n8n.
 *
 * `deriveAutomation` needs four facts. Fetching them from the n8n public API on
 * every dashboard render would put a third-party network call — and its timeout —
 * in front of every page load, so each is answered from data we already hold:
 *
 *  · `connected`         — the stored connection status.
 *  · `workflowInstalled` — a `jobs` row can only exist because the workflow ran
 *    and called us, so its presence is proof. A connected instance with no jobs
 *    yet also counts as installed; the alternative would raise a false
 *    "workflow not installed" alert on a healthy new workspace.
 *  · `lastPulse`         — the newest job, falling back to the last successful
 *    connection test. Null when neither has ever happened, which is honest: we
 *    have not heard from n8n.
 *  · `failedRuns`        — jobs that failed in the last 24h. Scoped to a day so a
 *    long-fixed failure stops raising an alert forever.
 */
function deriveN8n(row: N8nRow | null, jobs: JobRow[]): StudioData['n8n'] {
  const connected = row?.status === 'connected';
  const DAY_MS = 24 * 60 * 60 * 1000;
  const since = Date.now() - DAY_MS;

  const stamps = jobs
    .map((j) => Date.parse(j.created_at))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => b - a);

  const lastJob = stamps[0];
  const tested = row?.last_tested_at ? Date.parse(row.last_tested_at) : NaN;
  const pulse = Math.max(lastJob ?? 0, Number.isFinite(tested) ? tested : 0);

  return {
    url: row?.base_url ?? '',
    connected,
    workflowInstalled: jobs.length > 0 || connected,
    lastPulse: pulse > 0 ? new Date(pulse).toISOString() : null,
    failedRuns: jobs.filter(
      (j) => (j.status === 'failed' || j.status === 'error') && Date.parse(j.created_at) >= since,
    ).length,
  };
}

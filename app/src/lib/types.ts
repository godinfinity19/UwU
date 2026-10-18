import { z } from 'zod';

/**
 * The data contract, at the seam.
 *
 * These schemas are what a real Supabase response is parsed *through*, not a
 * description of it. Anything the product relies on is encoded here, so a shape
 * that would break a rule cannot be constructed — in TypeScript at author time
 * and at runtime when the row arrives.
 *
 * Two rules are enforced by shape rather than trusted:
 *
 *  · a blocked connection cannot exist without a reason and a fix route, so the
 *    UI can never render a dead end;
 *  · aggregate counts are absent from every entity. Totals are counted from
 *    rows in `derive.ts`, which is the only way the KPI, the platform table and
 *    the goal ring cannot disagree with each other.
 */

export const PLATFORMS = ['youtube', 'tiktok', 'facebook', 'instagram', 'snapchat'] as const;
export const platformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof platformSchema>;

/** fixed categorical slot per platform — assigned once, never cycled */
export const PLATFORM_SERIES: Record<Platform, 1 | 2 | 3 | 4 | 5> = {
  youtube: 1,
  tiktok: 2,
  facebook: 3,
  instagram: 4,
  snapchat: 5,
};

/**
 * Platform names are message keys. The display string is resolved by the
 * component through `useLabels()` — a constant in a data module cannot hold two
 * languages, and holding one is what makes a product monolingual by accident.
 */
export const PLATFORM_KEY: Record<Platform, `platform.${Platform}`> = {
  youtube: 'platform.youtube',
  tiktok: 'platform.tiktok',
  facebook: 'platform.facebook',
  instagram: 'platform.instagram',
  snapchat: 'platform.snapchat',
};

/* ── the clip lifecycle ──────────────────────────────────────────────────────
   Six states. Who may perform each transition is not decorative — two of them
   are the product's only real safety guarantees, so the machine is declared as
   data and the panel renders from the same declaration the rules read. */

export const CLIP_STATUSES = ['draft', 'approved', 'scheduled', 'published', 'failed', 'rejected'] as const;
export const clipStatusSchema = z.enum(CLIP_STATUSES);
export type ClipStatus = z.infer<typeof clipStatusSchema>;

export type Actor = 'n8n' | 'owner' | 'dashboard' | 'reconciler';

export type Transition = {
  from: ClipStatus | 'none';
  to: ClipStatus;
  by: Actor;
  /** the one-line rule, rendered verbatim in the state-machine panel */
  rule: string;
  /** guarded transitions name the current status in the WHERE clause */
  guarded?: boolean;
};

export const TRANSITIONS: readonly Transition[] = [
  { from: 'none', to: 'draft', by: 'n8n', rule: 'Every clip is generated as a draft — there is no other entry path for clips.' },
  { from: 'draft', to: 'approved', by: 'owner', rule: 'Human review. First rule: nothing publishes without human approval.' },
  { from: 'draft', to: 'rejected', by: 'owner', rule: 'Human review.' },
  { from: 'rejected', to: 'draft', by: 'owner', rule: 'Reset — returns a rejected clip to the queue.' },
  {
    from: 'approved',
    to: 'scheduled',
    by: 'dashboard',
    guarded: true,
    rule: 'Guarded gate: update asserts current status. A second click sees the status changed and is rejected.',
  },
  {
    from: 'scheduled',
    to: 'published',
    by: 'n8n',
    guarded: true,
    rule: 'Only n8n writes "published" — no other code holds this permission.',
  },
  {
    from: 'scheduled',
    to: 'approved',
    by: 'reconciler',
    rule: 'Reconciler only rolls backward. It never advances to "published" — the worst possible failure is a double post.',
  },
  { from: 'published', to: 'draft', by: 'owner', rule: 'Manual reset.' },
] as const;

/* ── source videos ───────────────────────────────────────────────────────── */

export const sourceStatusSchema = z.enum(['queued', 'processing', 'done', 'error']);
export type SourceStatus = z.infer<typeof sourceStatusSchema>;

export const sourceVideoSchema = z.object({
  id: z.string(),
  platformVideoId: z.string(),
  title: z.string(),
  url: z.string().url(),
  durationSec: z.number().int().positive(),
  /** the true source frame — kept so the quality readout can be honest */
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  status: sourceStatusSchema,
  /** stamped the moment the row is claimed, cleared when the run ends */
  claimedAt: z.string().datetime().nullable(),
  error: z.string().nullable(),
  createdAt: z.string().datetime(),
  tint: z.string(),
});
export type SourceVideo = z.infer<typeof sourceVideoSchema>;

/* ── clips ───────────────────────────────────────────────────────────────── */

export const clipSchema = z
  .object({
    id: z.string(),
    sourceId: z.string(),
    title: z.string(),
    caption: z.string(),
    hashtags: z.array(z.string()),
    startSec: z.number().nonnegative(),
    endSec: z.number().positive(),
    viralityScore: z.number().min(0).max(100),
    status: clipStatusSchema,
    /** null until the encode lands — a clip row exists before its media does */
    storageKey: z.string().nullable(),
    hasThumbnail: z.boolean(),
    /**
     * A short-lived signed URL for the poster frame, minted by the loader.
     *
     * Optional rather than required: the clip media lives in a PRIVATE bucket, so
     * a usable URL only exists for as long as a signature does — it is a property
     * of the request, not of the row. The loader signs a bounded newest-first
     * window (see `SIGN_LIMIT`), so an older card legitimately has none and falls
     * back to the design's tinted preview frame rather than a broken image.
     *
     * `hasThumbnail` above stays the source of truth for "an object exists"; this
     * only answers "can the browser fetch it right now".
     */
    thumbnailUrl: z.string().nullable().optional(),
    hasCaptions: z.boolean(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    /** stamped when a publish run claimed it; this is what the reconciler reads */
    publishingSince: z.string().datetime().nullable(),
  })
  .refine((c) => c.endSec > c.startSec, { message: 'endSec must follow startSec' });
export type Clip = z.infer<typeof clipSchema>;

/* ── posts — the per-platform truth ──────────────────────────────────────── */

export const postStatusSchema = z.enum(['scheduled', 'publishing', 'published', 'failed']);
export type PostStatus = z.infer<typeof postStatusSchema>;

export const postSchema = z.object({
  id: z.string(),
  clipId: z.string(),
  platform: platformSchema,
  /** null falls back to the clip caption — this field is an override only */
  title: z.string().nullable(),
  hashtags: z.array(z.string()),
  scheduledAt: z.string().datetime().nullable(),
  publishedAt: z.string().datetime().nullable(),
  status: postStatusSchema,
  externalPostId: z.string().nullable(),
  error: z.string().nullable(),
  /** platform-reported; null is a real answer, not a zero */
  views: z.number().int().nonnegative().nullable(),
  likes: z.number().int().nonnegative().nullable(),
  comments: z.number().int().nonnegative().nullable(),
});
export type Post = z.infer<typeof postSchema>;

/* ── connections ─────────────────────────────────────────────────────────── */

/**
 * How a platform's token stays alive is a *kind*, not a date. Three kinds exist
 * and they fail differently, so the UI must not flatten them into one badge: a
 * rotating refresh token invalidated on use, a fixed refresh token, and Meta's —
 * which has no refresh at all and simply dies at sixty days.
 */
export const renewalSchema = z.enum(['rotating', 'fixed', 'manual-only']);
export type Renewal = z.infer<typeof renewalSchema>;

export const connectionSchema = z
  .object({
    platform: platformSchema,
    status: z.enum(['connected', 'disconnected', 'expired']),
    accountName: z.string().nullable(),
    connectedAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime().nullable(),
    renewal: renewalSchema,
    /** app credentials entered once by the owner, per ADR-027 */
    appConfigured: z.boolean(),
    /**
     * A platform that cannot publish must say why and where to fix it.
     * Required-nullable, not optional: a blocked row without a route is not a
     * shape this codebase is able to represent.
     *
     * The reason is a **message key**, not a sentence. A blocker carrying Arabic
     * prose can only ever be shown in Arabic — which is exactly how the first
     * pass ended up with a language switch that moved the layout and nothing
     * else.
     */
    blockedBy: z
      .object({
        reasonKey: z.string(),
        reasonParams: z.record(z.union([z.string(), z.number()])).optional(),
        fixHref: z.string(),
        fixLabelKey: z.string(),
      })
      .nullable(),
  })
  .refine((c) => (c.status === 'connected' ? c.blockedBy === null : true), {
    message: 'a connected platform cannot carry a blocker',
  });
export type Connection = z.infer<typeof connectionSchema>;

export const n8nSchema = z.object({
  url: z.string(),
  connected: z.boolean(),
  workflowInstalled: z.boolean(),
  lastPulse: z.string().datetime().nullable(),
  failedRuns: z.number().int().nonnegative(),
});
export type N8n = z.infer<typeof n8nSchema>;

/* ── runs — what the activity centre watches ─────────────────────────────── */

export const runKindSchema = z.enum(['produce', 'finder', 'publish']);
export type RunKind = z.infer<typeof runKindSchema>;

/** measured, not guessed — the progress bar is elapsed time against this */
export const EXPECTED_SEC: Record<RunKind, number> = { produce: 900, finder: 20, publish: 90 };

export const RUN_KEY: Record<RunKind, `run.${RunKind}`> = {
  produce: 'run.produce',
  finder: 'run.finder',
  publish: 'run.publish',
};

export const runSchema = z.object({
  id: z.string(),
  kind: runKindSchema,
  subject: z.string(),
  startedAt: z.string().datetime(),
  status: z.enum(['running', 'done', 'failed']),
  /** the platform's own words on failure — never a generic string */
  message: z.string().nullable(),
});
export type Run = z.infer<typeof runSchema>;

/* ── ideas ───────────────────────────────────────────────────────────────── */

export const ideaPlatformSchema = z.object({
  platform: platformSchema,
  format: z.string(),
  lengthSec: z.number().int().positive(),
  share: z.number().min(0).max(100),
  bestHour: z.number().int().min(0).max(23),
});

export const ideaSchema = z.object({
  id: z.string(),
  title: z.string(),
  hook: z.string(),
  summary: z.string(),
  benefit: z.string(),
  bestWindow: z.string(),
  costMinUsd: z.number().nonnegative(),
  costMaxUsd: z.number().nonnegative(),
  platforms: z.array(ideaPlatformSchema).min(1),
});
export type Idea = z.infer<typeof ideaSchema>;

/* ── tools & cost ────────────────────────────────────────────────────────── */

export const toolSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  purpose: z.string(),
  whenNeeded: z.string(),
  priceMinUsd: z.number().nonnegative(),
  priceMaxUsd: z.number().nonnegative(),
  unit: z.string(),
  note: z.string().nullable(),
  url: z.string().nullable(),
  alternatives: z.array(z.string()),
  /** true when this line is already part of the running stack */
  inUse: z.boolean(),
});
export type Tool = z.infer<typeof toolSchema>;

export const costScenarioSchema = z.object({
  id: z.string(),
  name: z.string(),
  blurb: z.string(),
  monthlyUsd: z.number().nonnegative(),
  toolIds: z.array(z.string()),
});
export type CostScenario = z.infer<typeof costScenarioSchema>;

/* ── the content profile — what the AI is told ───────────────────────────── */

export const contentProfileSchema = z.object({
  domain: z.string(),
  description: z.string(),
  mainGoal: z.string(),
  audience: z.string(),
  monthlyBudgetUsd: z.number().nonnegative(),
  device: z.string(),
  plan: z.string(),
  languages: z.array(z.string()).min(1),
  tone: z.string(),
  cadencePerWeek: z.number().int().positive(),
  notes: z.string(),
});
export type ContentProfile = z.infer<typeof contentProfileSchema>;

/* ── settings ────────────────────────────────────────────────────────────── */

export const settingsSchema = z.object({
  automationLevel: z.enum(['manual', 'review', 'auto']),
  dailyPostLimit: z.number().int().positive(),
  defaultPlatforms: z.array(platformSchema),
  timezone: z.string(),
  aiPrimary: z.enum(['gemini', 'nim', 'ollama']),
  aiFallback: z.enum(['gemini', 'nim', 'ollama']),
  requirePublishConfirmation: z.boolean(),
  /**
   * May a clip be published straight from `draft`, with no human approval step?
   *
   * Two different questions live near each other and must not be confused:
   * `requirePublishConfirmation` asks "must someone press confirm at the moment of
   * publishing" (an anti-autopilot guard); this one asks "must the clip have been
   * REVIEWED and moved to `approved` first" (a content-quality gate). An owner can
   * reasonably want one without the other.
   *
   * Default false — review required. That is the safe end and it matches the
   * TRANSITIONS table above, whose `draft → approved` rule is the product's
   * declared first rule.
   */
  allowPublishWithoutReview: z.boolean(),
  /**
   * The workspace's subscription tier.
   *
   * ⚠️ **Display state only.** Nothing in this codebase is gated by it — no limit
   * moves, no feature switches off, no payment is taken. It exists so the product
   * can *show* which package a workspace is on, and so billing has one obvious
   * place to write when it arrives. Do not start reading it as a permission
   * without wiring the gate at the same time; a tier that silently means nothing
   * is the same class of lie as a setting nothing enforces.
   */
  tier: z.enum(['free', 'creator', 'business']),
});

export const TIERS = ['free', 'creator', 'business'] as const;
export type Tier = (typeof TIERS)[number];
export type Settings = z.infer<typeof settingsSchema>;

/* ── people ──────────────────────────────────────────────────────────────── */

/**
 * A member of the ACTIVE organization.
 *
 * `id` is the auth user id, not a `profiles` row id — the two were the same
 * thing while a profile's `org_id` was the tenancy, and migration 0013 separated
 * them. `role` carries all four roles for the same reason: `admin` and `viewer`
 * exist now, and folding them into `member` on the way in would make the
 * overview disagree with the team page about the same person.
 *
 * `lastSeen` was removed rather than kept nullable. Nothing has ever written
 * `profiles.last_seen_at`, so every row rendered "never seen" — a column that
 * always answers the same way is not data, it is a rumour about a feature that
 * does not exist.
 */
export const memberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  handle: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  role: z.enum(['owner', 'admin', 'member', 'viewer']),
  joinedAt: z.string().datetime(),
});
export type Member = z.infer<typeof memberSchema>;

/* ── goals ───────────────────────────────────────────────────────────────── */

/**
 * A goal stores its *target and window only*. `achieved` is never stored: it is
 * counted from published posts, which is why the ring and the KPI cannot drift
 * apart no matter which one the reader looks at first.
 */
export const goalSchema = z.object({
  id: z.string(),
  period: z.enum(['month', 'quarter', 'half', 'year']),
  /** a message key — same reason as `PLATFORM_KEY` */
  labelKey: z.string(),
  target: z.number().int().positive(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
});
export type Goal = z.infer<typeof goalSchema>;

/* ── plans ───────────────────────────────────────────────────────────────── */

export const planStepSchema = z.object({ label: z.string(), done: z.boolean() });

export const planSchema = z.object({
  id: z.string(),
  title: z.string(),
  basedOn: z.string(),
  horizon: z.string(),
  budgetUsd: z.number().nonnegative(),
  steps: z.array(planStepSchema).min(1),
});
export type Plan = z.infer<typeof planSchema>;

/* ── credits / usage ─────────────────────────────────────────────────────── */

export const usageLineSchema = z.object({
  id: z.string(),
  label: z.string(),
  vendor: z.string(),
  used: z.number().nonnegative(),
  included: z.number().nonnegative(),
  unit: z.string(),
  unitCostUsd: z.number().nonnegative(),
});
export type UsageLine = z.infer<typeof usageLineSchema>;

/* ── the whole payload ───────────────────────────────────────────────────── */

export const studioDataSchema = z.object({
  sources: z.array(sourceVideoSchema),
  clips: z.array(clipSchema),
  posts: z.array(postSchema),
  connections: z.array(connectionSchema).length(5),
  n8n: n8nSchema,
  runs: z.array(runSchema),
  ideas: z.array(ideaSchema),
  tools: z.array(toolSchema),
  scenarios: z.array(costScenarioSchema),
  profile: contentProfileSchema,
  settings: settingsSchema,
  members: z.array(memberSchema),
  goals: z.array(goalSchema),
  plans: z.array(planSchema),
  usage: z.array(usageLineSchema),
});
export type StudioData = z.infer<typeof studioDataSchema>;

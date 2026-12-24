import { z } from 'zod';

import { SCHEDULE_WINDOW, YOUTUBE_PRIVACY } from '@/lib/publishing/options/limits';
import type { StartChoices } from '@/lib/templates/content-repost/engine';
import { CLIPS_COUNT_MAX, CLIPS_COUNT_MIN, DEFAULT_CLIPS_COUNT, isClipsSeconds } from '@/lib/templates/content-repost/options';
import { CLIPS_QUALITIES, DEFAULT_CLIPS_QUALITY } from '@/lib/templates/content-repost/quality';
import { MAX_REQUEST_DESTINATIONS } from '@/lib/templates/content-repost/request';
import { DEFAULT_STORY_COUNT, DEFAULT_STORY_STYLE, STORY_COUNT_MAX, STORY_COUNT_MIN, STORY_GAP, STORY_STYLES } from '@/lib/templates/content-repost/stories';

/**
 * ── What a Full StoryX automation keeps, and when its stories go out (ADR-139 #1, ADR-141) ──
 *
 * Client-safe. An automation of stories keeps the choices a stories run takes (style, count, picture), whether its
 * hook lines are written and burned, the accounts its stories go to and each platform's one choice, and how it
 * publishes: a timeline (the first publication's date and time, and the gap between stories, fifteen minutes at the
 * least) or drafts (everything made and nothing set to go out; the customer schedules each). The minute reads it with
 * this schema every time, so it never works from a value it does not take.
 *
 * One timeline runs across videos: a new video's first story goes a gap after the latest time one was set for
 * (`automations.last_slot_at`), so two videos never land on each other, and never sooner than the server takes a time.
 */

export const STORIES_SETTINGS_VERSION = 1;

/** How far ahead of now the first story is set at the soonest: the server's window and two minutes of margin. */
export const SLOT_LEAD_MS = SCHEDULE_WINDOW.minAheadMs + 2 * 60_000;
const MINUTE_MS = 60_000;
const GAP_MAX_MINUTES = STORY_GAP.daysMax * 24 * 60;

const storyOptions = z.strictObject({ aiLabel: z.boolean() });

const publishSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('timeline'),
    firstAt: z.iso.datetime({ offset: true }),
    gapMinutes: z.number().int().min(STORY_GAP.minMinutes).max(GAP_MAX_MINUTES),
  }),
  z.strictObject({ mode: z.literal('drafts') }),
]);

export const storiesSettingsSchema = z.strictObject({
  v: z.literal(STORIES_SETTINGS_VERSION),
  style: z.enum(STORY_STYLES),
  count: z.number().int().min(STORY_COUNT_MIN).max(STORY_COUNT_MAX),
  quality: z.enum(CLIPS_QUALITIES),
  hooks: z.boolean(),
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  destinations: z.array(z.guid()).max(MAX_REQUEST_DESTINATIONS),
  stories: z.strictObject({ facebook: storyOptions, instagram: storyOptions }),
  publish: publishSchema,
});

export type StoriesSettings = z.infer<typeof storiesSettingsSchema>;
export type AutomationPublish = z.infer<typeof publishSchema>;

/** A new automation of stories: the story window's own defaults, drafts until a timeline is set, and the hooks on. */
export function defaultStoriesSettings(): StoriesSettings {
  return {
    v: STORIES_SETTINGS_VERSION,
    style: DEFAULT_STORY_STYLE,
    count: DEFAULT_STORY_COUNT,
    quality: DEFAULT_CLIPS_QUALITY,
    hooks: true,
    destinations: [],
    stories: { facebook: { aiLabel: false }, instagram: { aiLabel: false } },
    publish: { mode: 'drafts' },
  };
}

/** Stored settings read again; null for anything this version does not take. */
export function readStoriesSettings(stored: unknown): StoriesSettings | null {
  const parsed = storiesSettingsSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

// ── clips (ADR-143) ──────────────────────────────────────────────────────────

export const CLIPS_SETTINGS_VERSION = 1;

/**
 * What an automation of clips keeps, and what a pasted link's job carries: the choices a clips run takes (how many,
 * the picture), whether each clip's hook line is written and burned in (ADR-152; on unless turned off, so settings
 * kept before the hooks reached clips read as on), the accounts its clips go to, the choices the pipeline cannot read
 * from the writer (a YouTube video's visibility, the board each Pin goes on, a Spotlight's language), and how they go
 * out. A Pin's board is a Pinterest board id, as Pinterest's API names one.
 */
export const clipsSettingsSchema = z.strictObject({
  v: z.literal(CLIPS_SETTINGS_VERSION),
  count: z.number().int().min(CLIPS_COUNT_MIN).max(CLIPS_COUNT_MAX),
  quality: z.enum(CLIPS_QUALITIES),
  // how long a clip lasts at least, for a job whose run is still to start; none for the service's own clips
  seconds: z.number().int().refine(isClipsSeconds).optional(),
  hooks: z.boolean().default(true),
  destinations: z.array(z.guid()).max(MAX_REQUEST_DESTINATIONS),
  youtubePrivacy: z.enum(YOUTUBE_PRIVACY),
  pinterestBoards: z.record(z.guid(), z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)),
  locale: z.enum(['en', 'ar']),
  publish: publishSchema,
});

export type ClipsSettings = z.infer<typeof clipsSettingsSchema>;

/** A new automation of clips: the count and the picture "Customise" opens on, the hooks on, public on YouTube, drafts until a timeline is set. */
export function defaultClipsSettings(): ClipsSettings {
  return {
    v: CLIPS_SETTINGS_VERSION,
    count: DEFAULT_CLIPS_COUNT,
    quality: DEFAULT_CLIPS_QUALITY,
    hooks: true,
    destinations: [],
    youtubePrivacy: 'public',
    pinterestBoards: {},
    locale: 'ar',
    publish: { mode: 'drafts' },
  };
}

export function readClipsSettings(stored: unknown): ClipsSettings | null {
  const parsed = clipsSettingsSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

/**
 * What a job started by a pasted link carries (`automation_jobs.settings`, migration 0029): what its run makes and
 * the choices for it, clips or stories. A pasted link's clips and stories wait as drafts for a person's go.
 */
export const jobPlanSchema = z.discriminatedUnion('format', [
  z.strictObject({ v: z.literal(1), format: z.literal('clips'), clips: clipsSettingsSchema }),
  z.strictObject({ v: z.literal(1), format: z.literal('stories'), stories: storiesSettingsSchema }),
]);

export type JobPlan = z.infer<typeof jobPlanSchema>;

export function readJobPlan(stored: unknown): JobPlan | null {
  const parsed = jobPlanSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

/** What a plan's run is told as it starts, and the accounts it is meant for. */
export function startOf(plan: JobPlan): { readonly choices: StartChoices; readonly destinations: readonly string[] } {
  if (plan.format === 'stories') {
    const { style, quality, count, destinations } = plan.stories;
    return { choices: { format: 'stories', style, quality, count }, destinations };
  }
  const { quality, count, seconds, destinations } = plan.clips;
  return { choices: { format: 'clips', quality, count, ...(seconds !== undefined ? { seconds } : {}) }, destinations };
}

/**
 * The times, in milliseconds, a video's `count` stories go out at: none for drafts; on a timeline, the first at the
 * first time set or a gap after the latest one set before (whichever is later), never sooner than `SLOT_LEAD_MS`
 * from now, and each next a gap later.
 */
export function slotsFor(count: number, publish: AutomationPublish, lastSlotAt: string | null, nowMs: number): number[] {
  if (publish.mode === 'drafts' || count <= 0) return [];
  const gapMs = publish.gapMinutes * MINUTE_MS;
  const afterLast = lastSlotAt === null ? Number.NEGATIVE_INFINITY : Date.parse(lastSlotAt) + gapMs;
  const first = Math.max(Date.parse(publish.firstAt), afterLast, nowMs + SLOT_LEAD_MS);
  return Array.from({ length: count }, (_, index) => first + index * gapMs);
}

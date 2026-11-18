/**
 * ── What each built platform allows at publish time, in numbers ─────────────
 *
 * One source for the publish window (its counters and its checks) and the server (its schemas, `schema.ts`), from
 * the platforms' own pages read on 2026-11-17 (`docs/research/publish-options-by-platform.md`). A bound Meta does
 * not state is the product's own and says so. Client-safe and zod-free: the window imports it.
 */

/** A Reel on a Facebook Page: the Reels publishing guide and the Page Video Reels reference (v27.0). */
export const FACEBOOK = {
  /** not stated by Meta: the product's own bound for a title */
  titleMax: 255,
  /** the description a publication keeps (`publications.caption`, 2,200) */
  descriptionMax: 2200,
  /** hashtags appended to the description; Meta states no limit, the product keeps Instagram's */
  hashtagsMax: 30,
  /** countries a Reel's audience may be kept to (`targeting.geo_locations.countries`); the product's own bound */
  countriesMax: 25,
  /** the youngest age a Reel may be kept from (`targeting.age_min`) */
  minAges: [13, 15, 18, 21, 25] as const,
  /** the A/B Testing API: 2 to 4 versions in one test, from 30 minutes to a week */
  abVersionsMax: 4,
  abMinutesMin: 30,
  abMinutesMax: 7 * 24 * 60,
  /** a thumbnail on the Video Thumbnails edge: 10 MB at most */
  coverMaxBytes: 10 * 1024 * 1024,
} as const;

/** What an A/B test is judged by: the goals Meta lists that a Reel is measured on. */
export const AB_GOALS = ['REELS_PLAYS', 'AVG_TIME_WATCHED', 'REACTIONS', 'COMMENTS', 'SHARES', 'IMPRESSIONS_UNIQUE'] as const;
export type AbGoal = (typeof AB_GOALS)[number];

/** A Reel on Instagram: the IG User Media reference (v27.0). */
export const INSTAGRAM = {
  captionMax: 2200,
  /** hashtags in the caption, its own and the ones added: 30 */
  hashtagsMax: 30,
  /** @ mentions in the caption: 20 */
  mentionsMax: 20,
  /** collaborators on a Reel: 3 usernames */
  collaboratorsMax: 3,
  /** people tagged: not stated for Reels; the product's own bound */
  peopleTagsMax: 20,
  /** a Reel's audio renamed: not stated; the product's own bound */
  audioNameMax: 100,
  /** a Reel runs at most 15 minutes, so its cover frame is no later than that */
  coverAtMsMax: 15 * 60_000,
} as const;

/** How a trial Reel graduates to everyone (`trial_params.graduation_strategy`), or no trial at all. */
export const TRIAL_MODES = ['off', 'manual', 'performance'] as const;
export type TrialMode = (typeof TRIAL_MODES)[number];

/**
 * When a scheduled clip may go out: Facebook's own window for a scheduled Reel, more than 10 minutes ahead and at
 * most 29 days. The product keeps the same window for Instagram, whose API schedules nothing, so one rule holds
 * for both.
 */
export const SCHEDULE_WINDOW = { minAheadMs: 10 * 60_000, maxAheadMs: 29 * 24 * 3600_000 } as const;

/**
 * The largest image a cover may be once the page has made it (a frame of the clip, or one picked and resized). A
 * request carries a cover for the Reel and one for each A/B version, four at most, and Next refuses a server
 * action's body past 2 MB (`next.config.mjs`): four of these fit with room for the rest (`limits.test.ts`).
 */
export const COVER_UPLOAD_MAX_BYTES = 450_000;

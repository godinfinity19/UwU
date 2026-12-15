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
  /** a Page Reel: 3 to 90 seconds (the Reels publishing guide; error 1363128) */
  reelSeconds: { min: 3, max: 90 },
  /**
   * a Page video, where a clip a Reel refuses goes (`/{page-id}/videos`, PRD-37): 1 second to 40 minutes and 2 GB
   * (Meta's video error codes 1363026 and 1363023, read 2026-12-15)
   */
  videoSeconds: { min: 1, max: 40 * 60 },
  videoBytesMax: 2 * 1024 * 1024 * 1024,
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

/**
 * A story on a Facebook Page or on Instagram (StoryX, ADR-141): the Stories guide and the IG User Media reference
 * (read 2026-11-27). Three to sixty seconds on both: the guide's table says ninety, its own limits sixty, and the
 * stricter is kept.
 */
export const STORY = { secondsMin: 3, secondsMax: 60 } as const;

/** A video on YouTube: the videos resource reference (read 2026-11-18, ADR-118). */
export const YOUTUBE = {
  /** `snippet.title`: 100 characters, with no `<` or `>` */
  titleMax: 100,
  /** `snippet.description`: 5,000 bytes, counted in UTF-8 (an Arabic letter is two) */
  descriptionBytesMax: 5000,
  /** `snippet.tags`: 500 characters in all, a tag with a space counting its quotes */
  tagsCharsMax: 500,
  /** tags offered one by one in the window: the product's own bound */
  tagsMax: 30,
  /** hashtags offered one by one, added to the description: the product's own bound (read 2026-12-08, ADR-153) */
  hashtagsMax: 15,
  /** YouTube's hashtag policy: past 60 hashtags in a video's words, it ignores every one of them */
  hashtagsInTextMax: 60,
  /** a category id as `videoCategories.list` names them: digits */
  categoryIdMax: 4,
  /**
   * the title and the description in other languages (`localizations`): YouTube states no most (the videos
   * reference, read 2026-12-09), so this is the product's own bound, kept well inside what one request carries
   */
  translationsMax: 20,
} as const;

/**
 * A language as YouTube names one: a BCP-47 code, as short as `ar` and as long as `sr-Latn` or `es-419`
 * (`i18nLanguages.list`, read 2026-12-09). It keys a video's words in that language (ADR-155).
 */
export const YOUTUBE_LANGUAGE_CODE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;

/** Who sees a YouTube video: chosen by the person; a scheduled one is private until its time. */
export const YOUTUBE_PRIVACY = ['public', 'unlisted', 'private'] as const;
export type YouTubePrivacy = (typeof YOUTUBE_PRIVACY)[number];

/** A video's licence, `status.license` (the videos reference, read 2026-12-08): YouTube's standard one, or Creative Commons. */
export const YOUTUBE_LICENSES = ['youtube', 'creativeCommon'] as const;
export type YouTubeLicense = (typeof YOUTUBE_LICENSES)[number];

/** A post on TikTok: the Direct Post reference (read 2026-11-18, ADR-118). */
export const TIKTOK = {
  /** `post_info.title`, the caption with its hashtags: 2,200 UTF-16 code units */
  captionMax: 2200,
  /** hashtags appended to the caption; TikTok states no limit, the product keeps Instagram's */
  hashtagsMax: 30,
  /** a cover frame is no later than the longest post TikTok takes, 10 minutes */
  coverAtMsMax: 10 * 60_000,
} as const;

/** Who sees a TikTok post: one of the levels the creator's account offers now, chosen every time with no default. */
export const TIKTOK_PRIVACY_LEVELS = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] as const;
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY_LEVELS)[number];

/** A Spotlight or a Story on a Snapchat public profile: the Public Profile API's asset pages (read 2026-11-18, ADR-119). */
export const SNAPCHAT = {
  /** a Spotlight's `description`, its hashtags included: 160 characters */
  descriptionMax: 160,
  /** hashtags appended to it: the product's own bound, inside the 160 */
  hashtagsMax: 10,
  /** a Spotlight or a Story: an MP4 of 5 to 300 seconds */
  secondsMin: 5,
  secondsMax: 300,
  /** a link a viewer can open from the snap: a full http(s) address */
  linkMax: 2048,
} as const;

/** A Spotlight (kept on the profile and shown in Spotlight) or a Story (gone after its days). */
export const SNAPCHAT_KINDS = ['spotlight', 'story'] as const;
export type SnapchatKind = (typeof SNAPCHAT_KINDS)[number];

/** How many days a Story stays up: Snap's four (`customized_ttl`). */
export const SNAPCHAT_STORY_DAYS = [1, 2, 3, 7] as const;
export type SnapchatStoryDays = (typeof SNAPCHAT_STORY_DAYS)[number];

/** The language a Spotlight's words are in (`locale`): the product's two languages (ISSUES `W-101`). */
export const SNAPCHAT_LOCALES = ['en_US', 'ar_AE'] as const;
export type SnapchatLocale = (typeof SNAPCHAT_LOCALES)[number];

/** A post on X: its API v2 pages (read 2026-11-18, ADR-120). */
export const X_POST = {
  /** `text` as X weighs it (most letters one, others two, a link 23): 280, unless the account has Premium */
  textMax: 280,
  /** the words as typed, links at their full length: the product's own bound on what is read */
  rawMax: 4000,
  /** hashtags appended to the words: the product's own bound, inside the 280 */
  hashtagsMax: 10,
  /** a `tweet_video` of most accounts: 20 minutes */
  secondsMax: 20 * 60,
} as const;

/** Who may reply: everyone, or a circle X names (`reply_settings`); its "subscribers" needs Subscriptions and is not offered. */
export const X_REPLY_SETTINGS = ['everyone', 'following', 'mentionedUsers', 'verified'] as const;
export type XReplySetting = (typeof X_REPLY_SETTINGS)[number];

/** A video Pin: the Create Pin reference and Pinterest's product specs (read 2026-11-18, ADR-121). */
export const PINTEREST = {
  titleMax: 100,
  /** the description, its hashtags included */
  descriptionMax: 800,
  /** hashtags appended to it: the product's own bound, inside the 800 */
  hashtagsMax: 20,
  linkMax: 2048,
  altTextMax: 500,
  /** a video Pin: 4 seconds to 15 minutes */
  secondsMin: 4,
  secondsMax: 15 * 60,
  /** the most Pinterest accounts one request names a board for */
  boardsMax: 10,
} as const;

/** A video on Vimeo: the Edit a video reference and the upload guide (read 2026-11-25, ADR-136). */
export const VIMEO = {
  /** `name`: 128 characters */
  nameMax: 128,
  /** `description`: 5,000 characters */
  descriptionMax: 5000,
  /** a file of up to 24 hours (and 300 GB, far beyond a clip) */
  secondsMax: 24 * 3600,
  /** the latest moment a cover may be drawn from: within the longest file Vimeo takes */
  coverAtMsMax: 24 * 3600 * 1000,
} as const;

/**
 * Who can watch a Vimeo video (`privacy.view`), of the values the window offers: public, anyone with the link, only the
 * owner. Not offered: `password` (the password would travel through us and be kept with a scheduled publication),
 * `disable` and `team` (an embed-only video and a team's own), and `contacts` and `users`, which Vimeo marks deprecated.
 */
export const VIMEO_PRIVACY = ['anybody', 'unlisted', 'nobody'] as const;
export type VimeoPrivacy = (typeof VIMEO_PRIVACY)[number];

/** Who can comment (`privacy.comments`): anyone, or no one; `contacts` (the people the owner follows) is not offered. */
export const VIMEO_COMMENTS = ['anybody', 'nobody'] as const;
export type VimeoComments = (typeof VIMEO_COMMENTS)[number];

/** The Creative Commons licences a Vimeo video may be offered under (`license`); none is the default. */
export const VIMEO_LICENSES = ['by', 'by-sa', 'by-nd', 'by-nc', 'by-nc-sa', 'by-nc-nd', 'cc0'] as const;
export type VimeoLicense = (typeof VIMEO_LICENSES)[number];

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
 * request carries a cover for the Reel, one for each A/B version (four at most) and one for a Pin, and Next refuses a
 * server action's body past 2 MB (`next.config.mjs`): five of these fit with room for the rest (`limits.test.ts`).
 */
export const COVER_UPLOAD_MAX_BYTES = 390_000;

/**
 * The most covers one publish request may carry: the Reel's and each A/B version's (Facebook's four) and one more.
 * The window sends several accounts in one request (proposal 6) and starts a new one before a cover past this.
 */
export const COVERS_PER_REQUEST_MAX = FACEBOOK.abVersionsMax + 1;

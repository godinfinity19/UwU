import 'server-only';

import { z } from 'zod';

import { CLIPS_PER_RUN_MAX } from '@/lib/templates/content-repost/limits';

import {
  hasAngleBrackets,
  hashtagsIn,
  isHttpLink,
  languageRepeats,
  mentionsIn,
  normalizeHandle,
  normalizeHashtag,
  normalizeYouTubeTag,
  utf8Bytes,
  withHashtags,
  xWeight,
  youtubeTagsChars,
  youtubeWordsFit,
} from './compose';
import { COUNTRY_CODES } from './countries';
import {
  AB_GOALS,
  FACEBOOK,
  INSTAGRAM,
  PINTEREST,
  SNAPCHAT,
  SNAPCHAT_KINDS,
  SNAPCHAT_LOCALES,
  SNAPCHAT_STORY_DAYS,
  TIKTOK,
  TIKTOK_PRIVACY_LEVELS,
  TRIAL_MODES,
  VIMEO,
  VIMEO_COMMENTS,
  VIMEO_LICENSES,
  VIMEO_PRIVACY,
  X_POST,
  X_REPLY_SETTINGS,
  YOUTUBE,
  YOUTUBE_LANGUAGE_CODE,
  YOUTUBE_LICENSES,
  YOUTUBE_PRIVACY,
} from './limits';
import type {
  FacebookOptions,
  InstagramOptions,
  PinterestOptions,
  PublishRequest,
  SnapchatOptions,
  StoryOptions,
  TikTokOptions,
  VimeoOptions,
  XOptions,
  YouTubeOptions,
} from './types';

/**
 * ── What the publish window sends, checked before anything reaches a platform ──
 *
 * A server action is a public endpoint: every field is read again here, with the window's own rules (`compose.ts`)
 * and the platforms' own limits (`limits.ts`). Hashtags and account names are cleaned the way the window cleans
 * them, so what is sent is what was shown.
 */

const hashtag = z
  .string()
  .max(110)
  .refine((raw) => normalizeHashtag(raw) !== null, 'not a hashtag')
  .transform((raw) => normalizeHashtag(raw) ?? '');

const handle = z
  .string()
  .max(40)
  .refine((raw) => normalizeHandle(raw) !== null, 'not an account name')
  .transform((raw) => normalizeHandle(raw) ?? '');

const MIN_AGES: readonly number[] = FACEBOOK.minAges;

const abVersion = z.object({ title: z.string().max(FACEBOOK.titleMax), description: z.string().max(FACEBOOK.descriptionMax) });

const facebookSchema = z
  .object({
    title: z.string().max(FACEBOOK.titleMax),
    description: z.string().max(FACEBOOK.descriptionMax),
    hashtags: z.array(hashtag).max(FACEBOOK.hashtagsMax),
    countries: z.array(z.enum(COUNTRY_CODES)).max(FACEBOOK.countriesMax),
    minAge: z
      .number()
      .int()
      .refine((age) => MIN_AGES.includes(age), 'an age Facebook does not keep a Reel from')
      .transform((age) => age as NonNullable<FacebookOptions['minAge']>)
      .nullable(),
    aiLabel: z.boolean(),
    draft: z.boolean(),
    cover: z.boolean(),
    abTest: z
      .object({
        goal: z.enum(AB_GOALS),
        minutes: z.number().int().min(FACEBOOK.abMinutesMin).max(FACEBOOK.abMinutesMax),
        // the Reel itself is the first version: one to three more make two to four
        versions: z.array(abVersion).min(1).max(FACEBOOK.abVersionsMax - 1),
      })
      .nullable(),
  })
  .refine((options) => withHashtags(options.description, options.hashtags).length <= FACEBOOK.descriptionMax, 'too long with its hashtags');

const instagramSchema = z
  .object({
    caption: z.string().max(INSTAGRAM.captionMax),
    hashtags: z.array(hashtag).max(INSTAGRAM.hashtagsMax),
    shareToFeed: z.boolean(),
    collaborators: z.array(handle).max(INSTAGRAM.collaboratorsMax),
    peopleTags: z.array(handle).max(INSTAGRAM.peopleTagsMax),
    coverAtMs: z.number().int().min(0).max(INSTAGRAM.coverAtMsMax).nullable(),
    audioName: z.string().max(INSTAGRAM.audioNameMax),
    trial: z.enum(TRIAL_MODES),
    aiLabel: z.boolean(),
  })
  .refine((options) => {
    const text = withHashtags(options.caption, options.hashtags);
    return text.length <= INSTAGRAM.captionMax && hashtagsIn(text) <= INSTAGRAM.hashtagsMax && mentionsIn(text) <= INSTAGRAM.mentionsMax;
  }, 'beyond Instagram\'s limits for a caption');

const youtubeTag = z
  .string()
  .max(120)
  .refine((raw) => normalizeYouTubeTag(raw) !== null, 'not a tag YouTube takes')
  .transform((raw) => normalizeYouTubeTag(raw) ?? '');

const youtubeTitle = z.string().trim().min(1).max(YOUTUBE.titleMax).refine((title) => !hasAngleBrackets(title), 'a title holds no < or >');

const youtubeDescription = z
  .string()
  .max(YOUTUBE.descriptionBytesMax)
  .refine((words) => utf8Bytes(words) <= YOUTUBE.descriptionBytesMax, 'longer than 5000 bytes')
  .refine((words) => !hasAngleBrackets(words), 'a description holds no < or >');

/** A language as YouTube lists one: the window offers YouTube's own list, and a code of any other shape goes nowhere. */
const youtubeLanguage = z.string().regex(YOUTUBE_LANGUAGE_CODE, 'not a language code');

/** The title and the description in one more language, each held to the rules of the video's own (ADR-155). */
const youtubeTranslation = z.object({ language: youtubeLanguage, title: youtubeTitle, description: youtubeDescription });

const youtubeSchema = z
  .object({
    title: youtubeTitle,
    description: youtubeDescription,
    tags: z.array(youtubeTag).max(YOUTUBE.tagsMax),
    privacy: z.enum(YOUTUBE_PRIVACY),
    madeForKids: z.boolean(),
    syntheticMedia: z.boolean(),
    // ADR-153: a page loaded before these were offered sends none, and a video held for later was kept without them
    hashtags: z.array(hashtag).max(YOUTUBE.hashtagsMax).default([]),
    category: z
      .string()
      .regex(new RegExp(`^\\d{1,${YOUTUBE.categoryIdMax}}$`), 'not a category id')
      .nullable()
      .default(null),
    license: z.enum(YOUTUBE_LICENSES).default('youtube'),
    paidPromotion: z.boolean().default(false),
    notifySubscribers: z.boolean().default(true),
    // ADR-155: a page loaded before other languages were offered sends none, and a video held for later kept none
    language: youtubeLanguage.nullable().default(null),
    translations: z.array(youtubeTranslation).max(YOUTUBE.translationsMax).default([]),
  })
  .refine((options) => youtubeTagsChars(options.tags) <= YOUTUBE.tagsCharsMax, 'tags longer than YouTube takes')
  // the hashtags go after the words in every language, so each language's description is counted with them
  .refine(
    (options) => [options, ...options.translations].every((words) => youtubeWordsFit(words.description, options.hashtags)),
    'beyond YouTube\'s limits for a description with its hashtags',
  )
  // YouTube refuses words in another language while the title's own is unsaid (`defaultLanguageNotSet`)
  .refine((options) => options.translations.length === 0 || options.language !== null, 'another language needs the language of the title')
  .refine((options) => !languageRepeats(options.language, options.translations.map((translation) => translation.language)), 'a language is written once');

const tiktokSchema = z
  .object({
    caption: z.string().max(TIKTOK.captionMax),
    hashtags: z.array(hashtag).max(TIKTOK.hashtagsMax),
    privacy: z.enum(TIKTOK_PRIVACY_LEVELS).nullable(),
    allowComments: z.boolean(),
    allowDuet: z.boolean(),
    allowStitch: z.boolean(),
    coverAtMs: z.number().int().min(0).max(TIKTOK.coverAtMsMax).nullable(),
    brandContent: z.boolean(),
    brandOrganic: z.boolean(),
    aiLabel: z.boolean(),
    // a page loaded before drafts existed sends none, and a publication kept before then holds none: a post (ADR-126)
    draft: z.boolean().default(false),
  })
  // TikTok's guidelines: who can watch is chosen by the person every time; a draft's is chosen in TikTok
  .refine((options) => options.draft || options.privacy !== null, 'a post needs who can watch it')
  .refine((options) => withHashtags(options.caption, options.hashtags).length <= TIKTOK.captionMax, 'too long with its hashtags')
  // TikTok's guidelines: branded content cannot be seen by its creator alone
  .refine((options) => !(options.brandContent && options.privacy === 'SELF_ONLY'), 'branded content cannot be private');

/** A link a viewer opens from a post: a full http(s) address, or empty for none. */
const link = (max: number) => z.string().max(max).refine((value) => value === '' || isHttpLink(value), 'not an http(s) address');

const snapchatSchema = z
  .object({
    kind: z.enum(SNAPCHAT_KINDS),
    description: z.string().max(SNAPCHAT.descriptionMax),
    hashtags: z.array(hashtag).max(SNAPCHAT.hashtagsMax),
    locale: z.enum(SNAPCHAT_LOCALES),
    storyDays: z.literal(SNAPCHAT_STORY_DAYS),
    link: link(SNAPCHAT.linkMax),
  })
  .refine((options) => withHashtags(options.description, options.hashtags).length <= SNAPCHAT.descriptionMax, 'too long with its hashtags');

const xSchema = z
  .object({
    text: z.string().max(X_POST.rawMax),
    hashtags: z.array(hashtag).max(X_POST.hashtagsMax),
    replySettings: z.enum(X_REPLY_SETTINGS),
    aiLabel: z.boolean(),
    partnership: z.boolean(),
  })
  .refine((options) => xWeight(withHashtags(options.text, options.hashtags)) <= X_POST.textMax, 'too long with its hashtags');

const pinterestSchema = z
  .object({
    title: z.string().max(PINTEREST.titleMax),
    description: z.string().max(PINTEREST.descriptionMax),
    hashtags: z.array(hashtag).max(PINTEREST.hashtagsMax),
    link: link(PINTEREST.linkMax),
    altText: z.string().max(PINTEREST.altTextMax),
    aiModified: z.boolean(),
    // each Pinterest account's board, by the account's id: digits, as Pinterest hands them out
    boards: z.record(z.guid(), z.string().regex(/^\d{1,30}$/)).refine((boards) => Object.keys(boards).length <= PINTEREST.boardsMax, 'too many boards'),
  })
  .refine((options) => withHashtags(options.description, options.hashtags).length <= PINTEREST.descriptionMax, 'too long with its hashtags');

const vimeoSchema = z.object({
  name: z.string().trim().min(1).max(VIMEO.nameMax),
  description: z.string().max(VIMEO.descriptionMax),
  view: z.enum(VIMEO_PRIVACY),
  comments: z.enum(VIMEO_COMMENTS),
  license: z.enum(VIMEO_LICENSES).nullable(),
  // a video held before covers reached Vimeo kept no moment: it goes with Vimeo's own
  coverAtMs: z.number().int().min(0).max(VIMEO.coverAtMsMax).nullable().default(null),
});

const storySchema = z.object({ aiLabel: z.boolean() });

const whenSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('now') }),
  z.object({ mode: z.literal('schedule'), at: z.iso.datetime({ offset: true }) }),
]);

export const publishRequestSchema = z.object({
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  runId: z.guid(),
  clip: z.number().int().min(1).max(CLIPS_PER_RUN_MAX),
  accountIds: z.array(z.guid()).min(1).max(10),
  when: whenSchema,
  facebook: facebookSchema.nullable(),
  instagram: instagramSchema.nullable(),
  // a page loaded before YouTube and TikTok existed sends neither; it still publishes to the others
  youtube: youtubeSchema.nullable().default(null),
  tiktok: tiktokSchema.nullable().default(null),
  snapchat: snapchatSchema.nullable().default(null),
  x: xSchema.nullable().default(null),
  pinterest: pinterestSchema.nullable().default(null),
  vimeo: vimeoSchema.nullable().default(null),
  // a clips run's window sends none: its clip goes out as Reels and posts
  stories: z.object({ facebook: storySchema.nullable(), instagram: storySchema.nullable() }).nullable().default(null),
}) satisfies z.ZodType<PublishRequest, unknown>;

/** Each platform's options as a publication keeps them, read again before the scheduler sends a held one. */
export const instagramOptionsSchema = instagramSchema satisfies z.ZodType<InstagramOptions, unknown>;
export const facebookOptionsSchema = facebookSchema satisfies z.ZodType<FacebookOptions, unknown>;
export const youtubeOptionsSchema = youtubeSchema satisfies z.ZodType<YouTubeOptions, unknown>;
export const tiktokOptionsSchema = tiktokSchema satisfies z.ZodType<TikTokOptions, unknown>;
export const snapchatOptionsSchema = snapchatSchema satisfies z.ZodType<SnapchatOptions, unknown>;
export const xOptionsSchema = xSchema satisfies z.ZodType<XOptions, unknown>;
export const pinterestOptionsSchema = pinterestSchema satisfies z.ZodType<PinterestOptions, unknown>;
export const vimeoOptionsSchema = vimeoSchema satisfies z.ZodType<VimeoOptions, unknown>;
export const storyOptionsSchema = storySchema satisfies z.ZodType<StoryOptions, unknown>;

export type { FacebookOptions, InstagramOptions, PinterestOptions, PublishRequest, SnapchatOptions, TikTokOptions, VimeoOptions, XOptions, YouTubeOptions };

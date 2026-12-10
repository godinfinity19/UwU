import type { CountryCode } from './countries';
import type {
  AbGoal,
  SnapchatKind,
  SnapchatLocale,
  SnapchatStoryDays,
  TikTokPrivacy,
  TrialMode,
  VimeoComments,
  VimeoLicense,
  VimeoPrivacy,
  XReplySetting,
  YouTubeLicense,
  YouTubePrivacy,
} from './limits';

/**
 * ── What the publish window sends, per platform ──────────────────────────────
 *
 * Plain types, client-safe: the window builds them and the server's schemas (`schema.ts`) check them before any
 * of it reaches a platform. Hashtags and account names travel without their # and @.
 */

/** One more version of a Facebook Reel in an A/B test: its own title and description (its cover comes as a file). */
export type AbVersion = { readonly title: string; readonly description: string };

export type FacebookOptions = {
  readonly title: string;
  readonly description: string;
  readonly hashtags: readonly string[];
  /** the countries the Reel is kept to; none keeps it to no country */
  readonly countries: readonly CountryCode[];
  /** the youngest age the Reel is shown to, or null for no restriction */
  readonly minAge: 13 | 15 | 18 | 21 | 25 | null;
  readonly aiLabel: boolean;
  /** left on the Page as a draft for a person to publish, instead of published */
  readonly draft: boolean;
  /** a cover image comes with the request as the file `cover` */
  readonly cover: boolean;
  /** an A/B test of the Reel against 1 to 3 more versions, judged by `goal` for `minutes` */
  readonly abTest: { readonly goal: AbGoal; readonly minutes: number; readonly versions: readonly AbVersion[] } | null;
};

export type InstagramOptions = {
  readonly caption: string;
  readonly hashtags: readonly string[];
  readonly shareToFeed: boolean;
  readonly collaborators: readonly string[];
  readonly peopleTags: readonly string[];
  /** the frame of the clip the cover is, in milliseconds, or null for Instagram's own choice */
  readonly coverAtMs: number | null;
  readonly audioName: string;
  readonly trial: TrialMode;
  readonly aiLabel: boolean;
};

/** A video on YouTube (ADR-118): a vertical clip of 3 minutes or less shows as a Short by itself. */
export type YouTubeOptions = {
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacy: YouTubePrivacy;
  /** YouTube asks every upload whether it is made for children (COPPA) */
  readonly madeForKids: boolean;
  /** realistic altered or synthetic content, as YouTube asks creators to say */
  readonly syntheticMedia: boolean;
  /** added to the description, which is where YouTube reads a hashtag: up to three show by the title (ADR-153) */
  readonly hashtags: readonly string[];
  /** a category as `videoCategories.list` names it, or null for the channel's default */
  readonly category: string | null;
  readonly license: YouTubeLicense;
  /** the video holds paid product placement, as YouTube asks creators to say (`paidProductPlacementDetails`) */
  readonly paidPromotion: boolean;
  /** the channel's subscribers are told of the new video, as YouTube does unless asked not to */
  readonly notifySubscribers: boolean;
  /**
   * the language the title and the description are written in, as YouTube lists it (`snippet.defaultLanguage`), or
   * null when nobody said: YouTube asks for it once the words are given in another language too (ADR-155)
   */
  readonly language: string | null;
  /** the title and the description in other languages: YouTube shows each viewer the one that matches them */
  readonly translations: readonly YouTubeTranslation[];
};

/** A video's title and description in one more language, as `localizations` takes them (ADR-155). */
export type YouTubeTranslation = { readonly language: string; readonly title: string; readonly description: string };

/** A category a video can be put in, in the reader's language, as YouTube names it. */
export type YouTubeCategory = { readonly id: string; readonly title: string };

/** A language a video's words can be in, named in the reader's language, as YouTube lists it. */
export type YouTubeLanguage = { readonly code: string; readonly name: string };

/**
 * A post on TikTok (ADR-118), as its content sharing guidelines ask the post page to take it: the privacy chosen by
 * the person every time (never by default), every interaction off until they turn it on, a commercial disclosure,
 * and the music usage confirmation agreed to before the post. Or a draft left in the creator's inbox (ADR-126), which
 * goes with the file alone: its words, cover and visibility are chosen in TikTok, so it carries no visibility here.
 */
export type TikTokOptions = {
  readonly caption: string;
  readonly hashtags: readonly string[];
  /** who can watch the post; null only for a draft */
  readonly privacy: TikTokPrivacy | null;
  readonly allowComments: boolean;
  readonly allowDuet: boolean;
  readonly allowStitch: boolean;
  /** the frame of the clip the cover is, in milliseconds, or null for the first frame */
  readonly coverAtMs: number | null;
  /** a paid partnership promoting someone else ("Branded content") */
  readonly brandContent: boolean;
  /** promoting the creator's own business ("Your brand") */
  readonly brandOrganic: boolean;
  readonly aiLabel: boolean;
  /** sent to the creator's TikTok inbox as a draft, to finish and post in the app (`video.upload`), not posted */
  readonly draft: boolean;
};

/**
 * A snap on a Snapchat public profile (ADR-119): a Spotlight, with words of up to 160 characters in the language they
 * are in, or a Story that stays up for its days. Either can carry a link a viewer opens from it.
 */
export type SnapchatOptions = {
  readonly kind: SnapchatKind;
  /** a Spotlight's words; a Story takes none */
  readonly description: string;
  readonly hashtags: readonly string[];
  readonly locale: SnapchatLocale;
  readonly storyDays: SnapchatStoryDays;
  /** a full http(s) address, or empty for none */
  readonly link: string;
};

/**
 * A post on X (ADR-120): its words with their hashtags, weighed as X weighs them against 280; who may reply; and the
 * two disclosures X takes, media made with AI and a paid partnership.
 */
export type XOptions = {
  readonly text: string;
  readonly hashtags: readonly string[];
  readonly replySettings: XReplySetting;
  readonly aiLabel: boolean;
  readonly partnership: boolean;
};

/**
 * A video Pin (ADR-121): its title, its description with its hashtags, a link, the words a screen reader says for it,
 * whether it was made or modified with AI, and the board each Pinterest account's Pin goes on (by account id). Its
 * cover is an image that travels beside the request, never in it.
 */
export type PinterestOptions = {
  readonly title: string;
  readonly description: string;
  readonly hashtags: readonly string[];
  /** a full http(s) address, or empty for none */
  readonly link: string;
  readonly altText: string;
  readonly aiModified: boolean;
  readonly boards: Readonly<Record<string, string>>;
};

/** A Pinterest board a Pin can go on, as the window lists it. */
export type PinterestBoard = { readonly id: string; readonly name: string };

/**
 * A video on Vimeo (ADR-136): its title and its description, who can watch it and who can comment on it, and the
 * Creative Commons licence it is offered under, or none.
 */
export type VimeoOptions = {
  readonly name: string;
  readonly description: string;
  readonly view: VimeoPrivacy;
  readonly comments: VimeoComments;
  readonly license: VimeoLicense | null;
  /** the moment Vimeo draws the video's thumbnail from, once it is available (ADR-157); null leaves Vimeo's own */
  readonly coverAtMs: number | null;
};

/**
 * A TikTok creator's settings as they are now, read when the publish window opens and again right before a post
 * (TikTok asks both): the account's name, the visibilities it offers, the interactions it turned off, and the longest
 * video it may post.
 */
export type TikTokCreator = {
  readonly nickname: string;
  readonly username: string | null;
  readonly privacyOptions: readonly TikTokPrivacy[];
  readonly commentDisabled: boolean;
  readonly duetDisabled: boolean;
  readonly stitchDisabled: boolean;
  readonly maxSeconds: number | null;
};

/**
 * A story's own choice (StoryX): whether it says it was made with AI. A story carries no words, and no field shares
 * it as a Reel: that switch is in Meta's own apps alone (`lib/meta/stories.ts`).
 */
export type StoryOptions = { readonly aiLabel: boolean };

/** A stories run's clip, as the stories it goes out as on each platform that publishes stories: null where none is asked. */
export type StoryDelivery = { readonly facebook: StoryOptions | null; readonly instagram: StoryOptions | null };

/** Now, or at a time (an ISO instant with its offset) in the schedule window. */
export type PublishWhen = { readonly mode: 'now' } | { readonly mode: 'schedule'; readonly at: string };

/** One clip of a run, to the accounts chosen, with each platform's own fields and one time for all. */
export type PublishRequest = {
  readonly runId: string;
  readonly clip: number;
  readonly accountIds: readonly string[];
  readonly when: PublishWhen;
  readonly facebook: FacebookOptions | null;
  readonly instagram: InstagramOptions | null;
  readonly youtube: YouTubeOptions | null;
  readonly tiktok: TikTokOptions | null;
  readonly snapchat: SnapchatOptions | null;
  readonly x: XOptions | null;
  readonly pinterest: PinterestOptions | null;
  readonly vimeo: VimeoOptions | null;
  /** a stories run's clip, as stories (StoryX); none for a clips run */
  readonly stories?: StoryDelivery | null;
};

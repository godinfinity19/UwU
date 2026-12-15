import type { MessageKey, Params } from '@/lib/messages';
import {
  hasAngleBrackets,
  hashtagsIn,
  isHttpLink,
  languageRepeats,
  mentionsIn,
  normalizeHandle,
  normalizeHashtag,
  normalizeYouTubeTag,
  scheduleProblem,
  utf8Bytes,
  withHashtags,
  xWeight,
  youtubeTagsChars,
  youtubeWordsFit,
} from '@/lib/publishing/options/compose';
import { defaultTikTokOptions, TIKTOK_INBOX_DRAFT } from '@/lib/publishing/options/defaults';
import { FACEBOOK, INSTAGRAM, PINTEREST, SNAPCHAT, TIKTOK, VIMEO, X_POST, YOUTUBE, type TikTokPrivacy, type VimeoPrivacy } from '@/lib/publishing/options/limits';
import type {
  FacebookOptions,
  InstagramOptions,
  PinterestOptions,
  PublishRequest,
  PublishWhen,
  SnapchatOptions,
  TikTokOptions,
  VimeoOptions,
  XOptions,
  YouTubeOptions,
} from '@/lib/publishing/options/types';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── The publish window's model (ADR-117…ADR-120) ─────────────────────────────
 *
 * Pure and client-safe: what a person types becomes the request the server reads again with its own schema
 * (`lib/publishing/options/schema.ts`). The window cleans hashtags, tags and account names the way the server does,
 * counts what each platform counts, sends only the accounts turned on and each platform's fields only to it, and
 * reads a scheduled time in the person's own clock before it is sent as an instant.
 */

/**
 * An account the window can publish to, and why this clip cannot go there when it cannot: a Facebook Reel's length,
 * the longest video a TikTok account may post, or a TikTok account whose settings could not be read.
 */
export type DraftAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly name: string;
  readonly blocked: MessageKey | null;
  /** the account this one came with under one sign-in (an Instagram account's Page); absent or null for one that stands alone */
  readonly pairedWith?: string | null;
};

/** Now, or a time as a `datetime-local` field holds it: the person's own clock, to the minute. */
export type WhenDraft = { readonly mode: 'now' } | { readonly mode: 'schedule'; readonly local: string };

/**
 * A TikTok post as the window holds it. TikTok's content sharing guidelines: no visibility until the person chooses
 * one, every interaction off until it is turned on, and the commercial disclosure as a switch of its own with what it
 * discloses under it (sent only while the switch is on). Turned into a draft for the creator's inbox (ADR-126), it
 * keeps what was typed for a post, so turning the draft off again brings it back, and sends none of it.
 */
export type TikTokDraft = TikTokOptions & { readonly disclose: boolean };

export type Draft = {
  /** the accounts turned on, in the order they were */
  readonly chosen: readonly string[];
  readonly when: WhenDraft;
  readonly facebook: FacebookOptions;
  readonly instagram: InstagramOptions;
  readonly youtube: YouTubeOptions;
  readonly tiktok: TikTokDraft;
  readonly snapchat: SnapchatOptions;
  readonly x: XOptions;
  readonly pinterest: PinterestOptions;
  readonly vimeo: VimeoOptions;
};

// each platform's options before anything is chosen live with the pipeline's, so the two start a post alike
export { defaultFacebook, defaultInstagram, defaultPinterest, defaultSnapchat, defaultVimeo, defaultX, defaultYouTube } from '@/lib/publishing/options/defaults';

export function defaultTikTok(): TikTokDraft {
  return { ...defaultTikTokOptions(), disclose: false };
}

/**
 * The platforms whose post is finished in their own app this time, so the window sends them neither words nor a
 * cover: TikTok while its post is a draft for the creator's inbox (ADR-126).
 */
export function finishedInApp(drafts: { readonly tiktok: TikTokDraft }): readonly PublishingPlatform[] {
  return drafts.tiktok.draft ? ['tiktok'] : [];
}

/** How long an A/B test runs, each with its words (`pub.dur.*`): Meta takes thirty minutes to a week. */
export const AB_DURATIONS = [
  { key: '30m', minutes: 30 },
  { key: '1h', minutes: 60 },
  { key: '3h', minutes: 180 },
  { key: '6h', minutes: 360 },
  { key: '12h', minutes: 720 },
  { key: '1d', minutes: 1440 },
  { key: '3d', minutes: 4320 },
  { key: '7d', minutes: 10_080 },
] as const;

// ── hashtags and account names, typed ────────────────────────────────────────

/** A hashtag, an account name, or a YouTube tag (which may hold spaces: "street food"). */
export type TagKind = 'hashtag' | 'handle' | 'youtube';
export type TagRefusal = 'invalid' | 'duplicate' | 'full';

const CLEAN: Record<TagKind, (raw: string) => string | null> = { hashtag: normalizeHashtag, handle: normalizeHandle, youtube: normalizeYouTubeTag };

/**
 * One tag added as typed: cleaned the way the server cleans it, once whatever its case, and never past `max` (nor,
 * for YouTube's tags, past the characters YouTube counts for them all).
 */
export function addTag(
  list: readonly string[],
  raw: string,
  kind: TagKind,
  max: number,
): { readonly list: readonly string[]; readonly refused: TagRefusal | null } {
  const tag = CLEAN[kind](raw);
  if (tag === null) return { list, refused: 'invalid' };
  if (list.some((held) => held.toLowerCase() === tag.toLowerCase())) return { list, refused: 'duplicate' };
  const next = [...list, tag];
  if (list.length >= max || (kind === 'youtube' && youtubeTagsChars(next) > YOUTUBE.tagsCharsMax)) return { list, refused: 'full' };
  return { list: next, refused: null };
}

/** Words pasted or typed into a tag field, split where a person separates them: a YouTube tag ends only at a comma or a line. */
export function splitTyped(raw: string, kind: TagKind = 'hashtag'): string[] {
  const separators = kind === 'youtube' ? /[,،\n]+/u : /[\s,،]+/u;
  return raw
    .split(separators)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

// ── what each platform counts ────────────────────────────────────────────────

/** A Facebook description's length as it is sent: its words, then the hashtags it does not already hold. */
export function facebookCount(options: FacebookOptions): number {
  return withHashtags(options.description, options.hashtags).length;
}

/** An Instagram caption as Instagram counts it: its characters, its hashtags and its mentions, as sent. */
export function instagramCounts(options: InstagramOptions): { readonly characters: number; readonly hashtags: number; readonly mentions: number } {
  const text = withHashtags(options.caption, options.hashtags);
  return { characters: text.length, hashtags: hashtagsIn(text), mentions: mentionsIn(text) };
}

/** Whether a Page Reel's details are within what Facebook takes (and the product's own bounds). */
export function facebookFits(options: FacebookOptions): boolean {
  if (options.title.length > FACEBOOK.titleMax || facebookCount(options) > FACEBOOK.descriptionMax) return false;
  if (options.hashtags.length > FACEBOOK.hashtagsMax || options.countries.length > FACEBOOK.countriesMax) return false;
  const test = options.abTest;
  if (!test) return true;
  const versionsFit = test.versions.every(
    (version) => version.title.length <= FACEBOOK.titleMax && withHashtags(version.description, options.hashtags).length <= FACEBOOK.descriptionMax,
  );
  const inRange = test.minutes >= FACEBOOK.abMinutesMin && test.minutes <= FACEBOOK.abMinutesMax;
  return versionsFit && inRange && test.versions.length >= 1 && test.versions.length <= FACEBOOK.abVersionsMax - 1;
}

/** The choices only a Reel takes, off: a clip that goes to a Page as a video is sent without them, as its panel shows. */
const REEL_CHOICES_OFF = { aiLabel: false, draft: false, abTest: null } as const satisfies Partial<FacebookOptions>;

/**
 * A Page's options as they will be sent, which is what the request and the review judge: a clip that goes to the Page
 * as a video (`facebookDoor`, PRD-37) goes without the Reel's own choices, whatever the draft still holds of them.
 */
export function facebookAsSent(options: FacebookOptions, pageVideo: boolean): FacebookOptions {
  return pageVideo ? { ...options, ...REEL_CHOICES_OFF } : options;
}

/** Whether an Instagram Reel's details are within what Instagram takes. */
export function instagramFits(options: InstagramOptions): boolean {
  const counts = instagramCounts(options);
  return (
    counts.characters <= INSTAGRAM.captionMax &&
    counts.hashtags <= INSTAGRAM.hashtagsMax &&
    counts.mentions <= INSTAGRAM.mentionsMax &&
    options.collaborators.length <= INSTAGRAM.collaboratorsMax &&
    options.peopleTags.length <= INSTAGRAM.peopleTagsMax &&
    options.audioName.length <= INSTAGRAM.audioNameMax
  );
}

/** Why a platform's details cannot be sent as they are: our words, and the platform's name where they need it. */
export type Problem = { readonly key: MessageKey; readonly params?: Params };

const overLimit = (platform: string): Problem => ({ key: 'pub.window.overLimit', params: { platform } });

/**
 * A YouTube video's words as YouTube counts them: the description with its hashtags in bytes (an Arabic letter takes
 * two), the hashtags in it, and the tags in characters.
 */
export function youtubeCounts(options: YouTubeOptions): { readonly descriptionBytes: number; readonly hashtags: number; readonly tagsChars: number } {
  const text = withHashtags(options.description, options.hashtags);
  return { descriptionBytes: utf8Bytes(text), hashtags: hashtagsIn(text), tagsChars: youtubeTagsChars(options.tags) };
}

/**
 * Why a YouTube video's details cannot be sent as they are, or null when they can. Its words in another language
 * (ADR-155) are held to what its own are: a title, no `<` or `>`, and YouTube's limits with the video's hashtags after
 * each description. YouTube also asks which language the title is in before it takes another, and keys the others by
 * their language, so each is kept once.
 */
export function youtubeProblem(options: YouTubeOptions): Problem | null {
  const { translations } = options;
  const worded = [options, ...translations];
  if (options.title.trim() === '') return { key: 'pub.window.youtubeTitle' };
  if (translations.some((translation) => translation.title.trim() === '')) return { key: 'pub.window.youtubeTranslationTitle' };
  if (worded.some(({ title, description }) => hasAngleBrackets(title) || hasAngleBrackets(description))) return { key: 'pub.window.youtubeBrackets' };
  if (translations.length > 0 && options.language === null) return { key: 'pub.window.youtubeLanguage' };
  if (languageRepeats(options.language, translations.map((translation) => translation.language))) return { key: 'pub.window.youtubeLanguageTwice' };
  const over =
    worded.some(({ title, description }) => title.length > YOUTUBE.titleMax || !youtubeWordsFit(description, options.hashtags)) ||
    translations.length > YOUTUBE.translationsMax ||
    youtubeTagsChars(options.tags) > YOUTUBE.tagsCharsMax ||
    options.tags.length > YOUTUBE.tagsMax ||
    options.hashtags.length > YOUTUBE.hashtagsMax;
  return over ? overLimit('YouTube') : null;
}

/** A YouTube video's choices as they are sent: its title and each language's trimmed, as the server reads them. */
const youtubeAsSent = (options: YouTubeOptions): YouTubeOptions => ({
  ...options,
  title: options.title.trim(),
  translations: options.translations.map((translation) => ({ ...translation, title: translation.title.trim() })),
});

/** A TikTok caption's length as it is sent: its words, then the hashtags it does not already hold. */
export function tiktokCount(options: TikTokDraft): number {
  return withHashtags(options.caption, options.hashtags).length;
}

/** Why a TikTok post cannot be sent as it is, or null when it can: TikTok asks for each of these before a post. */
export function tiktokProblem(options: TikTokDraft): Problem | null {
  // a draft goes with the file alone: what a post asks for is chosen in TikTok
  if (options.draft) return null;
  if (options.privacy === null) return { key: 'pub.window.tiktokPrivacy' };
  if (options.disclose && !options.brandContent && !options.brandOrganic) return { key: 'pub.window.tiktokDisclose' };
  if (options.disclose && options.brandContent && options.privacy === 'SELF_ONLY') return { key: 'pub.window.tiktokBrandPrivate' };
  return tiktokCount(options) > TIKTOK.captionMax || options.hashtags.length > TIKTOK.hashtagsMax ? overLimit('TikTok') : null;
}

/** A Spotlight's words as Snapchat counts them: its description, then the hashtags it does not already hold. */
export function snapchatCount(options: SnapchatOptions): number {
  return withHashtags(options.description, options.hashtags).length;
}

/** Why a snap cannot be sent as it is, or null when it can: a link that is not a full address, or words past 160. */
export function snapchatProblem(options: SnapchatOptions): Problem | null {
  if (options.link !== '' && !isHttpLink(options.link)) return { key: 'pub.window.snapchatLink' };
  if (options.kind === 'story') return null;
  return snapchatCount(options) > SNAPCHAT.descriptionMax || options.hashtags.length > SNAPCHAT.hashtagsMax ? overLimit('Snapchat') : null;
}

/** An X post's words as X weighs them: its text, then the hashtags it does not already hold. */
export function xCount(options: XOptions): number {
  return xWeight(withHashtags(options.text, options.hashtags));
}

/** Why an X post cannot be sent as it is, or null when it can: words past what X weighs as 280. */
export function xProblem(options: XOptions): Problem | null {
  return xCount(options) > X_POST.textMax || options.hashtags.length > X_POST.hashtagsMax || options.text.length > X_POST.rawMax ? overLimit('X') : null;
}

/** A Pin's description as Pinterest counts it: its words, then the hashtags it does not already hold. */
export function pinterestCount(options: PinterestOptions): number {
  return withHashtags(options.description, options.hashtags).length;
}

/** What a Pin's check needs beyond its words: the Pinterest accounts turned on, and its cover. */
export type PinContext = { readonly accountIds: readonly string[]; readonly hasCover: boolean };

/**
 * Why a Pin cannot be sent as it is, or null when it can: a board for each Pinterest account turned on, a cover (a
 * Pin for later keeps the one it was given until its time, ADR-156), a full link, and words within Pinterest's limits.
 */
export function pinterestProblem(options: PinterestOptions, context: PinContext): Problem | null {
  if (context.accountIds.some((id) => !options.boards[id])) return { key: 'pub.window.pinterestBoard' };
  if (!context.hasCover) return { key: 'pub.window.pinterestCover' };
  if (options.link !== '' && !isHttpLink(options.link)) return { key: 'pub.window.pinterestLink' };
  const over =
    options.title.length > PINTEREST.titleMax ||
    pinterestCount(options) > PINTEREST.descriptionMax ||
    options.hashtags.length > PINTEREST.hashtagsMax ||
    options.altText.length > PINTEREST.altTextMax;
  return over ? overLimit('Pinterest') : null;
}

/**
 * Why a Vimeo video cannot be sent as it is, or null when it can: Vimeo asks for a title and holds both its fields, and
 * `views` are the privacy views every Vimeo account turned on allows (Unlisted is for paid plans, `vimeo-views.ts`).
 */
export function vimeoProblem(options: VimeoOptions, views: readonly VimeoPrivacy[]): Problem | null {
  if (options.name.trim() === '') return { key: 'pub.window.vimeoTitle' };
  if (!views.includes(options.view)) return { key: 'pub.err.vimeoUnlisted' };
  return options.name.trim().length > VIMEO.nameMax || options.description.length > VIMEO.descriptionMax ? overLimit('Vimeo') : null;
}

/** The TikTok options a post sends: its visibility as chosen, and what the disclosure says only while it is on. */
function tiktokOptionsOf(draft: TikTokDraft, privacy: TikTokPrivacy): TikTokOptions {
  return {
    caption: draft.caption,
    hashtags: draft.hashtags,
    privacy,
    allowComments: draft.allowComments,
    allowDuet: draft.allowDuet,
    allowStitch: draft.allowStitch,
    coverAtMs: draft.coverAtMs,
    brandContent: draft.disclose && draft.brandContent,
    brandOrganic: draft.disclose && draft.brandOrganic,
    aiLabel: draft.aiLabel,
    draft: false,
  };
}

/** What TikTok is sent: a draft as the file alone, a post once the person has chosen who can watch it. */
function tiktokRequestOf(draft: TikTokDraft): TikTokOptions | null {
  if (draft.draft) return TIKTOK_INBOX_DRAFT;
  return draft.privacy === null ? null : tiktokOptionsOf(draft, draft.privacy);
}

// ── time ─────────────────────────────────────────────────────────────────────

/** An instant as a `datetime-local` field holds it: the person's own clock, to the minute. */
export function toLocalInput(ms: number): string {
  const at = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** A `datetime-local` value read as the person's own clock (the form the standard reads as local), or NaN. */
export function fromLocalInput(local: string): number {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? new Date(local).getTime() : Number.NaN;
}

const WHEN_WORDS = { tooSoon: 'pub.when.tooSoon', tooFar: 'pub.when.tooFar', invalid: 'pub.err.when' } as const satisfies Record<string, MessageKey>;

/** When a request goes out, or what is wrong with the time chosen. */
export function whenOf(when: WhenDraft, nowMs: number): PublishWhen | MessageKey {
  if (when.mode === 'now') return { mode: 'now' };
  const at = fromLocalInput(when.local);
  const problem = scheduleProblem(at, nowMs);
  return problem ? WHEN_WORDS[problem] : { mode: 'schedule', at: new Date(at).toISOString() };
}

// ── the request ──────────────────────────────────────────────────────────────

export type Built = { readonly ok: true; readonly request: PublishRequest } | { readonly ok: false; readonly key: MessageKey; readonly params?: Params };

/**
 * The request the window sends, or why it does not: no account turned on, a time outside the window, or details
 * past what a platform takes (named, so the person knows which panel to look at).
 */
export function buildRequest(
  draft: Draft,
  context: {
    readonly runId: string;
    readonly clip: number;
    readonly accounts: readonly DraftAccount[];
    readonly nowMs: number;
    readonly hasCover: boolean;
    /** whether the window made a cover for a Pin (a Pin is refused without one) */
    readonly hasPinterestCover: boolean;
    /** the privacy views every Vimeo account turned on allows, as read when the window opened */
    readonly vimeoViews: readonly VimeoPrivacy[];
    /** whether a Page takes this clip as a video, not a Reel (`facebookDoor`, PRD-37): its panel shows the Reel's own choices off */
    readonly pageVideo: boolean;
  },
): Built {
  const usable = new Map(context.accounts.filter((account) => !account.blocked).map((account) => [account.id, account]));
  const accountIds = [...new Set(draft.chosen)].filter((id) => usable.has(id));
  if (accountIds.length === 0) return { ok: false, key: 'pub.window.none' };
  const on = new Set(accountIds.map((id) => usable.get(id)?.platform));
  const pinterestIds = accountIds.filter((id) => usable.get(id)?.platform === 'pinterest');
  const pinContext = { accountIds: pinterestIds, hasCover: context.hasPinterestCover };

  const facebook = on.has('facebook') ? { ...facebookAsSent(draft.facebook, context.pageVideo), cover: context.hasCover } : null;
  if (facebook && !facebookFits(facebook)) return { ok: false, ...overLimit('Facebook') };
  const instagram = on.has('instagram') ? draft.instagram : null;
  if (instagram && !instagramFits(instagram)) return { ok: false, ...overLimit('Instagram') };
  const problem =
    (on.has('youtube') ? youtubeProblem(draft.youtube) : null) ??
    (on.has('tiktok') ? tiktokProblem(draft.tiktok) : null) ??
    (on.has('snapchat') ? snapchatProblem(draft.snapchat) : null) ??
    (on.has('x') ? xProblem(draft.x) : null) ??
    (on.has('pinterest') ? pinterestProblem(draft.pinterest, pinContext) : null) ??
    (on.has('vimeo') ? vimeoProblem(draft.vimeo, context.vimeoViews) : null);
  if (problem) return { ok: false, ...problem };

  const when = whenOf(draft.when, context.nowMs);
  if (typeof when === 'string') return { ok: false, key: when };
  // a YouTube video for later goes up at its time with the visibility that was chosen (ADR-129)
  const youtube = on.has('youtube') ? youtubeAsSent(draft.youtube) : null;
  const tiktok = on.has('tiktok') ? tiktokRequestOf(draft.tiktok) : null;
  // a Story carries no words: none are sent for it
  const snapchat = on.has('snapchat') ? (draft.snapchat.kind === 'story' ? { ...draft.snapchat, description: '', hashtags: [] } : draft.snapchat) : null;
  const x = on.has('x') ? draft.x : null;
  // only the boards of the Pinterest accounts turned on are sent
  const pinterest = on.has('pinterest') ? { ...draft.pinterest, boards: Object.fromEntries(pinterestIds.map((id) => [id, draft.pinterest.boards[id] ?? ''])) } : null;
  // like YouTube's, a Vimeo video for later is uploaded at its time with what was chosen (ADR-136)
  const vimeo = on.has('vimeo') ? { ...draft.vimeo, name: draft.vimeo.name.trim() } : null;
  return { ok: true, request: { runId: context.runId, clip: context.clip, accountIds, when, facebook, instagram, youtube, tiktok, snapchat, x, pinterest, vimeo } };
}

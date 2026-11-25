import type { MessageKey, Params } from '@/lib/messages';
import {
  hasAngleBrackets,
  hashtagsIn,
  isHttpLink,
  mentionsIn,
  normalizeHandle,
  normalizeHashtag,
  normalizeYouTubeTag,
  scheduleProblem,
  utf8Bytes,
  withHashtags,
  xWeight,
  youtubeTagsChars,
} from '@/lib/publishing/options/compose';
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

export function defaultFacebook(): FacebookOptions {
  return { title: '', description: '', hashtags: [], countries: [], minAge: null, aiLabel: false, draft: false, cover: false, abTest: null };
}

export function defaultInstagram(): InstagramOptions {
  return { caption: '', hashtags: [], shareToFeed: true, collaborators: [], peopleTags: [], coverAtMs: null, audioName: '', trial: 'off', aiLabel: false };
}

export function defaultYouTube(): YouTubeOptions {
  return { title: '', description: '', tags: [], privacy: 'public', madeForKids: false, syntheticMedia: false };
}

/** A Pin with no words yet, no board chosen, and no AI mark. */
export function defaultPinterest(): PinterestOptions {
  return { title: '', description: '', hashtags: [], link: '', altText: '', aiModified: false, boards: {} };
}

/** A Vimeo video with no words yet: public, open to comments, and under no licence, as Vimeo's own upload starts. */
export function defaultVimeo(): VimeoOptions {
  return { name: '', description: '', view: 'anybody', comments: 'anybody', license: null };
}

/** A post anyone may reply to, with neither disclosure. */
export function defaultX(): XOptions {
  return { text: '', hashtags: [], replySettings: 'everyone', aiLabel: false, partnership: false };
}

/** A Spotlight in the person's own language, a Story's day if they switch to one, and no link. */
export function defaultSnapchat(locale: 'en' | 'ar'): SnapchatOptions {
  return { kind: 'spotlight', description: '', hashtags: [], locale: locale === 'ar' ? 'ar_AE' : 'en_US', storyDays: 1, link: '' };
}

export function defaultTikTok(): TikTokDraft {
  return {
    caption: '',
    hashtags: [],
    privacy: null,
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    coverAtMs: null,
    disclose: false,
    brandContent: false,
    brandOrganic: false,
    aiLabel: false,
    draft: false,
  };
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

/** A YouTube video's words as YouTube counts them: the description in bytes (an Arabic letter takes two), the tags in characters. */
export function youtubeCounts(options: YouTubeOptions): { readonly descriptionBytes: number; readonly tagsChars: number } {
  return { descriptionBytes: utf8Bytes(options.description), tagsChars: youtubeTagsChars(options.tags) };
}

/** Why a YouTube video's details cannot be sent as they are, or null when they can. */
export function youtubeProblem(options: YouTubeOptions): Problem | null {
  if (options.title.trim() === '') return { key: 'pub.window.youtubeTitle' };
  if (hasAngleBrackets(options.title) || hasAngleBrackets(options.description)) return { key: 'pub.window.youtubeBrackets' };
  const counts = youtubeCounts(options);
  const over =
    options.title.length > YOUTUBE.titleMax ||
    counts.descriptionBytes > YOUTUBE.descriptionBytesMax ||
    counts.tagsChars > YOUTUBE.tagsCharsMax ||
    options.tags.length > YOUTUBE.tagsMax;
  return over ? overLimit('YouTube') : null;
}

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

/** What a Pin's check needs beyond its words: the Pinterest accounts turned on, whether it is for later, and its cover. */
export type PinContext = { readonly accountIds: readonly string[]; readonly scheduled: boolean; readonly hasCover: boolean };

/**
 * Why a Pin cannot be sent as it is, or null when it can: a board for each Pinterest account turned on, now and not
 * later (its cover is never kept), a cover, a full link, and words within Pinterest's limits.
 */
export function pinterestProblem(options: PinterestOptions, context: PinContext): Problem | null {
  if (context.accountIds.some((id) => !options.boards[id])) return { key: 'pub.window.pinterestBoard' };
  if (context.scheduled) return { key: 'pub.window.pinterestNow' };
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

/** A draft for the creator's inbox as it is sent: the file alone, nothing typed for a post going with it. */
const TIKTOK_INBOX_DRAFT: TikTokOptions = {
  caption: '',
  hashtags: [],
  privacy: null,
  allowComments: false,
  allowDuet: false,
  allowStitch: false,
  coverAtMs: null,
  brandContent: false,
  brandOrganic: false,
  aiLabel: false,
  draft: true,
};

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
  },
): Built {
  const usable = new Map(context.accounts.filter((account) => !account.blocked).map((account) => [account.id, account]));
  const accountIds = [...new Set(draft.chosen)].filter((id) => usable.has(id));
  if (accountIds.length === 0) return { ok: false, key: 'pub.window.none' };
  const on = new Set(accountIds.map((id) => usable.get(id)?.platform));
  const pinterestIds = accountIds.filter((id) => usable.get(id)?.platform === 'pinterest');
  const pinContext = { accountIds: pinterestIds, scheduled: draft.when.mode === 'schedule', hasCover: context.hasPinterestCover };

  const facebook = on.has('facebook') ? { ...draft.facebook, cover: context.hasCover } : null;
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
  const youtube = on.has('youtube') ? { ...draft.youtube, title: draft.youtube.title.trim() } : null;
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

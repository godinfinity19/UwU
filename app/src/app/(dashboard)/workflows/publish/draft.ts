import type { MessageKey, Params } from '@/lib/messages';
import { hashtagsIn, mentionsIn, normalizeHandle, normalizeHashtag, scheduleProblem, withHashtags } from '@/lib/publishing/options/compose';
import { FACEBOOK, INSTAGRAM } from '@/lib/publishing/options/limits';
import type { FacebookOptions, InstagramOptions, PublishRequest, PublishWhen } from '@/lib/publishing/options/types';

/**
 * ── The publish window's model (ADR-117) ─────────────────────────────────────
 *
 * Pure and client-safe: what a person types becomes the request the server reads again with its own schema
 * (`lib/publishing/options/schema.ts`). The window cleans hashtags and account names the way the server does,
 * counts what each platform counts, sends only the accounts turned on and each platform's fields only to it, and
 * reads a scheduled time in the person's own clock before it is sent as an instant.
 */

/** An account the window can publish to: a Facebook account is blocked when the clip is not a Reel's length. */
export type DraftAccount = {
  readonly id: string;
  readonly platform: 'facebook' | 'instagram';
  readonly name: string;
  readonly blocked: boolean;
};

/** Now, or a time as a `datetime-local` field holds it: the person's own clock, to the minute. */
export type WhenDraft = { readonly mode: 'now' } | { readonly mode: 'schedule'; readonly local: string };

export type Draft = {
  /** the accounts turned on, in the order they were */
  readonly chosen: readonly string[];
  readonly when: WhenDraft;
  readonly facebook: FacebookOptions;
  readonly instagram: InstagramOptions;
};

export function defaultFacebook(): FacebookOptions {
  return { title: '', description: '', hashtags: [], countries: [], minAge: null, aiLabel: false, draft: false, cover: false, abTest: null };
}

export function defaultInstagram(): InstagramOptions {
  return { caption: '', hashtags: [], shareToFeed: true, collaborators: [], peopleTags: [], coverAtMs: null, audioName: '', trial: 'off', aiLabel: false };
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

export type TagKind = 'hashtag' | 'handle';
export type TagRefusal = 'invalid' | 'duplicate' | 'full';

/** One tag added as typed: cleaned the way the server cleans it, once whatever its case, and never past `max`. */
export function addTag(
  list: readonly string[],
  raw: string,
  kind: TagKind,
  max: number,
): { readonly list: readonly string[]; readonly refused: TagRefusal | null } {
  const tag = kind === 'hashtag' ? normalizeHashtag(raw) : normalizeHandle(raw);
  if (tag === null) return { list, refused: 'invalid' };
  if (list.some((held) => held.toLowerCase() === tag.toLowerCase())) return { list, refused: 'duplicate' };
  if (list.length >= max) return { list, refused: 'full' };
  return { list: [...list, tag], refused: null };
}

/** Words pasted or typed into a tag field, split where a person separates them. */
export function splitTyped(raw: string): string[] {
  return raw.split(/[\s,،]+/u).filter((part) => part.length > 0);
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
  context: { readonly runId: string; readonly clip: number; readonly accounts: readonly DraftAccount[]; readonly nowMs: number; readonly hasCover: boolean },
): Built {
  const usable = new Map(context.accounts.filter((account) => !account.blocked).map((account) => [account.id, account]));
  const accountIds = [...new Set(draft.chosen)].filter((id) => usable.has(id));
  if (accountIds.length === 0) return { ok: false, key: 'pub.window.none' };
  const on = new Set(accountIds.map((id) => usable.get(id)?.platform));

  const facebook = on.has('facebook') ? { ...draft.facebook, cover: context.hasCover } : null;
  if (facebook && !facebookFits(facebook)) return { ok: false, key: 'pub.window.overLimit', params: { platform: 'Facebook' } };
  const instagram = on.has('instagram') ? draft.instagram : null;
  if (instagram && !instagramFits(instagram)) return { ok: false, key: 'pub.window.overLimit', params: { platform: 'Instagram' } };

  const when = whenOf(draft.when, context.nowMs);
  if (typeof when === 'string') return { ok: false, key: when };
  return { ok: true, request: { runId: context.runId, clip: context.clip, accountIds, when, facebook, instagram } };
}

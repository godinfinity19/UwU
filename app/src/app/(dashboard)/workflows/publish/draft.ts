import type { TikTokDraft } from '@/lib/publishing/draft';
import { normalizeHandle, normalizeHashtag, normalizeYouTubeTag, youtubeTagsChars } from '@/lib/publishing/options/compose';
import { defaultTikTokOptions } from '@/lib/publishing/options/defaults';
import { YOUTUBE } from '@/lib/publishing/options/limits';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── What is the publish window's own (ADR-117…ADR-120) ───────────────────────
 *
 * Pure and client-safe: how a tag typed into the window is cleaned, the lengths an A/B test is offered for, and how
 * each platform's panel starts. The draft, its limits and the request are `lib/publishing/draft.ts`.
 */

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

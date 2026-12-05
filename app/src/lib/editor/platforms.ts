import { utf8Bytes, withHashtags, xWeight, youtubeTagsChars } from '@/lib/publishing/options/compose';
import { FACEBOOK, INSTAGRAM, PINTEREST, SNAPCHAT, TIKTOK, VIMEO, X_POST, YOUTUBE } from '@/lib/publishing/options/limits';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── What a clip's words may be on each platform, for the editor (ADR-137) ────
 *
 * One table for the model's instructions and for the checks on what it wrote, read from the same limits the publish
 * window and the server's schemas use (`options/limits.ts`): a rule cannot be told to the model one way and enforced
 * another. `max` is the platform's (or the server's) limit and is enforced in code, since a model's schema enforces
 * no length (`docs/research/full-automation-sources.md` §1); `aim` is the product's own choice of what reads well and
 * is only asked for; a body's `words` is the product's own ceiling, the owner's word (2026-12-04), and is enforced in
 * code like a limit. Client-safe and zod-free.
 */

/** The most words a post's description holds on any platform, hashtags not counted: the owner's word (2026-12-04). */
export const DESCRIPTION_WORDS = 3;

/** How a platform counts words against its limit: UTF-16 units as `String.length`, UTF-8 bytes, or X's weights. */
export type Measure = 'chars' | 'utf8' | 'x';

export type WritingRules = {
  /** a title of its own; null where the platform has none */
  readonly title: { readonly max: number; readonly aim: number } | null;
  /** the body: a description or a caption, counted with its hashtags where the platform counts them together; `words` without them */
  readonly text: { readonly max: number; readonly words: number; readonly measure: Measure };
  /** `hashtags` travel in the body and count against it; `keywords` are YouTube's search tags, sent beside it */
  readonly tags: { readonly kind: 'hashtags' | 'keywords' | 'none'; readonly max: number; readonly aim: number };
  /** words a screen reader says for the post; null where the platform takes none */
  readonly alt: { readonly max: number } | null;
  /** how the platform's people write, and what the platform itself asks of a post: told to the model */
  readonly voice: string;
};

/** YouTube shows three of a description's hashtags by the title, so three is all the editor writes into one. */
export const YOUTUBE_DESCRIPTION_HASHTAGS = 3;

export const WRITING: { readonly [P in PublishingPlatform]: WritingRules } = {
  youtube: {
    title: { max: YOUTUBE.titleMax, aim: 60 },
    text: { max: YOUTUBE.descriptionBytesMax, words: DESCRIPTION_WORDS, measure: 'utf8' },
    tags: { kind: 'keywords', max: YOUTUBE.tagsMax, aim: 8 },
    alt: null,
    voice:
      'A Short. The title is accurate first: it says what the clip really holds, with the strongest words at its start, because a viewer may see only its beginning. ' +
      'The description names what the clip is about in words a person would search for, and may be followed by up to three hashtags the clip is truly about. ' +
      'Tags are plain search phrases, a few, each one something a person would type to find this clip. Never the characters < or >.',
  },
  facebook: {
    title: { max: FACEBOOK.titleMax, aim: 70 },
    text: { max: FACEBOOK.descriptionMax, words: DESCRIPTION_WORDS, measure: 'chars' },
    tags: { kind: 'hashtags', max: FACEBOOK.hashtagsMax, aim: 3 },
    alt: null,
    voice: 'A Reel on a Page. A short title, then warm words as the Page itself would say them to its followers. Few hashtags.',
  },
  instagram: {
    title: null,
    text: { max: INSTAGRAM.captionMax, words: DESCRIPTION_WORDS, measure: 'chars' },
    tags: { kind: 'hashtags', max: INSTAGRAM.hashtagsMax, aim: 4 },
    alt: null,
    voice:
      'A Reel. The caption is the hook and must stand by itself. Search reads the caption, so the clip\'s own subject is named in natural words. No @ mentions. A few hashtags the clip is truly about.',
  },
  tiktok: {
    title: null,
    text: { max: TIKTOK.captionMax, words: DESCRIPTION_WORDS, measure: 'chars' },
    tags: { kind: 'hashtags', max: TIKTOK.hashtagsMax, aim: 4 },
    alt: null,
    voice:
      'A caption people on TikTok would write: natural words that name what the clip is about, the way a person would search for it. TikTok flags stuffed keywords and loosely related hashtags as spam: a few hashtags, each one the clip\'s own subject.',
  },
  snapchat: {
    title: null,
    text: { max: SNAPCHAT.descriptionMax, words: DESCRIPTION_WORDS, measure: 'chars' },
    tags: { kind: 'hashtags', max: SNAPCHAT.hashtagsMax, aim: 2 },
    alt: null,
    voice: 'A Spotlight. Short words, and one or two hashtags: everything together stays under the limit.',
  },
  x: {
    title: null,
    text: { max: X_POST.textMax, words: DESCRIPTION_WORDS, measure: 'x' },
    tags: { kind: 'hashtags', max: X_POST.hashtagsMax, aim: 1 },
    alt: null,
    voice: 'A post. Sharp words that make a person stop. No links. One hashtag at most.',
  },
  pinterest: {
    title: { max: PINTEREST.titleMax, aim: 60 },
    text: { max: PINTEREST.descriptionMax, words: DESCRIPTION_WORDS, measure: 'chars' },
    tags: { kind: 'hashtags', max: PINTEREST.hashtagsMax, aim: 3 },
    alt: { max: PINTEREST.altTextMax },
    voice: 'A video Pin. A clear title of what the clip gives, a description in natural searchable words, and alt words that say plainly what is seen.',
  },
  vimeo: {
    title: { max: VIMEO.nameMax, aim: 70 },
    text: { max: VIMEO.descriptionMax, words: DESCRIPTION_WORDS, measure: 'chars' },
    tags: { kind: 'none', max: 0, aim: 0 },
    alt: null,
    voice: 'A video on Vimeo. A plain, descriptive title and a description that says what the video holds. No hashtags.',
  },
};

/** Words as a platform counts them. */
export function measure(text: string, by: Measure): number {
  if (by === 'utf8') return utf8Bytes(text);
  if (by === 'x') return xWeight(text);
  return text.length;
}

/** The body as it is sent: with its hashtags where they travel in it, and by itself where tags go beside it or nowhere. */
export function sentBody(platform: PublishingPlatform, text: string, tags: readonly string[]): string {
  return WRITING[platform].tags.kind === 'hashtags' ? withHashtags(text, tags) : text;
}

/** How much room YouTube's tags take against its 500, as YouTube counts them. */
export const keywordChars = youtubeTagsChars;

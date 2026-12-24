import { FACEBOOK, SCHEDULE_WINDOW, STORY, YOUTUBE } from './limits';

/**
 * ── The words a clip is published with, as a person types them ──────────────
 *
 * Pure and client-safe: the publish window checks as it is typed, and the server checks the same way before
 * anything reaches a platform (`schema.ts`).
 */

/** A hashtag's own letters: any script, its marks, digits and the underscore. */
const HASHTAG_BODY = /^[\p{L}\p{M}\p{N}_]{1,100}$/u;
const HASHTAG_IN_TEXT = /#[\p{L}\p{M}\p{N}_]+/gu;
/** An Instagram account name: letters, digits, the dot and the underscore, 30 at most. */
const HANDLE = /^[A-Za-z0-9._]{1,30}$/;
/** A mention starts the text or follows a space, so an address such as a@b is not one. */
const MENTION_IN_TEXT = /(^|\s)@[A-Za-z0-9._]+/g;

/** A hashtag as typed (`#Cairo`, ` مصر `) without its marks, or null when it is not one. */
export function normalizeHashtag(raw: string): string | null {
  const body = raw.trim().replace(/^#+/, '');
  return HASHTAG_BODY.test(body) ? body : null;
}

/** An account name as typed (`@studio`) without its @, or null when Instagram would not take it. */
export function normalizeHandle(raw: string): string | null {
  const body = raw.trim().replace(/^@/, '');
  return HANDLE.test(body) ? body : null;
}

/** How many hashtags the words hold, as Instagram counts them against its thirty. */
export function hashtagsIn(text: string): number {
  return text.match(HASHTAG_IN_TEXT)?.length ?? 0;
}

/** How many accounts the words mention, as Instagram counts them against its twenty. */
export function mentionsIn(text: string): number {
  return [...text.matchAll(MENTION_IN_TEXT)].length;
}

/** The words a platform is sent: the text, then on a line of its own every hashtag it does not already hold. */
export function withHashtags(text: string, tags: readonly string[]): string {
  const held = new Set((text.match(HASHTAG_IN_TEXT) ?? []).map((tag) => tag.slice(1).toLowerCase()));
  const added: string[] = [];
  for (const tag of tags) {
    const key = tag.toLowerCase();
    if (held.has(key)) continue;
    held.add(key);
    added.push(`#${tag}`);
  }
  if (added.length === 0) return text;
  const body = text.replace(/\s+$/, '');
  return body ? `${body}\n\n${added.join(' ')}` : added.join(' ');
}

/** How many bytes words take in UTF-8, as YouTube counts a description against its 5,000 (an Arabic letter is two). */
export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** A YouTube title, description or tag may hold neither `<` nor `>`. */
export function hasAngleBrackets(text: string): boolean {
  return /[<>]/.test(text);
}

/** Whether a YouTube description goes with these hashtags: inside its 5,000 bytes, and no more than 60 hashtags in all. */
export function youtubeWordsFit(description: string, hashtags: readonly string[]): boolean {
  const text = withHashtags(description, hashtags);
  return utf8Bytes(text) <= YOUTUBE.descriptionBytesMax && hashtagsIn(text) <= YOUTUBE.hashtagsInTextMax;
}

/**
 * Whether a language is written twice among a video's words: its own language and each other one, compared without
 * case, as BCP-47 codes are. YouTube keys the other languages by their code, so a second one would overwrite the first.
 */
export function languageRepeats(own: string | null, others: readonly string[]): boolean {
  const codes = [...(own === null ? [] : [own]), ...others].map((code) => code.toLowerCase());
  return new Set(codes).size < codes.length;
}

/** A YouTube tag as typed, its spaces folded, or null when YouTube would not take it (empty, a comma, `<` or `>`). */
export function normalizeYouTubeTag(raw: string): string | null {
  const tag = raw.trim().replace(/\s+/g, ' ');
  return tag.length > 0 && tag.length <= 100 && !/[,<>]/.test(tag) ? tag : null;
}

/** The characters YouTube counts for tags against its 500: each tag, its quotes when it holds a space, and a comma between. */
export function youtubeTagsChars(tags: readonly string[]): number {
  const own = tags.reduce((sum, tag) => sum + tag.length + (tag.includes(' ') ? 2 : 0), 0);
  return own + Math.max(0, tags.length - 1);
}

/** The code points X weighs as one (twitter-text's ranges: Latin, Arabic and most scripts); every other weighs two. */
const X_LIGHT: readonly (readonly [number, number])[] = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247],
];
/** What X weighs a link as, however long it is: the length of its t.co address. */
const X_LINK_WEIGHT = 23;
const X_LINK = /https?:\/\/\S+/giu;
/** A word that may be a bare address (`shop.com/new`), which X may also make a link. */
const X_BARE_ADDRESS = /(?<![\p{L}\p{N}@.])(?:[\p{L}\p{N}-]+\.)+[a-z]{2,}(?:\/\S*)?/giu;
/** An emoji grapheme: a pictograph, a flag (two regional indicators) or a keycap. */
const PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

/** Plain words as X weighs them: an emoji two, whatever joins it; any other code point one or two by its range. */
function weighPlain(text: string): number {
  let weight = 0;
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)) {
    if (PICTOGRAPH.test(segment)) {
      weight += 2;
      continue;
    }
    for (const char of segment) {
      const code = char.codePointAt(0) ?? 0;
      weight += X_LIGHT.some(([from, to]) => code >= from && code <= to) ? 1 : 2;
    }
  }
  return weight;
}

/**
 * Words as X weighs them against its 280 (twitter-text's rules): most letters, Latin and Arabic among them, one;
 * others (CJK, emoji) two; a link 23 whatever its length. A bare address X may or may not make a link weighs the
 * heavier of the two, so the window never sends what X would refuse.
 */
export function xWeight(text: string): number {
  let weight = 0;
  const unlinked = text.normalize('NFC').replace(X_LINK, () => {
    weight += X_LINK_WEIGHT;
    return '';
  });
  const plain = unlinked.replace(X_BARE_ADDRESS, (address) => {
    weight += Math.max(weighPlain(address), X_LINK_WEIGHT);
    return '';
  });
  return weight + weighPlain(plain);
}

/** Whether words hold a link as X counts one, a bare address it may make a link included: the same reading `xWeight` weighs by. */
export const hasXLink = (text: string): boolean => [X_LINK, X_BARE_ADDRESS].some((link) => text.normalize('NFC').search(link) !== -1);

/** Whether words are a full http(s) address a viewer can open (a Snapchat or Pinterest link): a scheme, a host with a dot. */
export function isHttpLink(text: string): boolean {
  try {
    const url = new URL(text);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

/** What is wrong with a time a clip is scheduled for, or null when it is in the window (`SCHEDULE_WINDOW`). */
export function scheduleProblem(atMs: number, nowMs: number): 'invalid' | 'tooSoon' | 'tooFar' | null {
  if (!Number.isFinite(atMs)) return 'invalid';
  const ahead = atMs - nowMs;
  if (ahead < SCHEDULE_WINDOW.minAheadMs) return 'tooSoon';
  if (ahead > SCHEDULE_WINDOW.maxAheadMs) return 'tooFar';
  return null;
}

/** Which of a Page's two doors a clip goes through on Facebook. */
export type FacebookDoor = 'reel' | 'video';

/**
 * Which of a Page's doors a clip goes through: a Reel when its length is one a Reel takes, a Page video when it is
 * not and Meta takes it as a video (PRD-37: a clip is routed, never refused, while a door takes it); none when neither
 * does or its run did not report its length.
 */
export function facebookDoor(seconds: number | null): FacebookDoor | null {
  if (seconds === null) return null;
  if (seconds >= FACEBOOK.reelSeconds.min && seconds <= FACEBOOK.reelSeconds.max) return 'reel';
  return seconds >= FACEBOOK.videoSeconds.min && seconds <= FACEBOOK.videoSeconds.max ? 'video' : null;
}

/** Whether a clip's length is one a story takes on both platforms (`STORY`); a length its run did not report is not. */
export function fitsStory(seconds: number | null): boolean {
  return seconds !== null && seconds >= STORY.secondsMin && seconds <= STORY.secondsMax;
}

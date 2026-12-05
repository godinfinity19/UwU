import { normalizeHashtag, normalizeYouTubeTag } from '@/lib/publishing/options/compose';
import { YOUTUBE } from '@/lib/publishing/options/limits';
import { countWords } from '@/lib/text';
import type { PublishingPlatform } from '@/types/db';

import { neverWord, usesUnsaid } from './lexicon';
import { keywordChars, measure, sentBody, WRITING, YOUTUBE_DESCRIPTION_HASHTAGS } from './platforms';
import type { Holding, WrittenWords } from './words';

/**
 * ── What a model wrote, made fit for its platform or refused (ADR-137) ───────
 *
 * The checks no model is trusted with. What it wrote is cleaned the way the publish window cleans a person's typing
 * (one line for a title, no link, no @ name, hashtags as a list), then measured the way its platform measures and
 * read against the room's two word lists (`lexicon.ts`). Words that fit are handed on; words that do not are held
 * with the one reason, and with a sentence the editor can be asked to fix them by. Nothing here cuts a sentence
 * short to make it fit: a title cut in its middle says something its writer did not. Pure and client-safe.
 */

/** A platform's words as a model returns them: anything may be missing or of the wrong kind. */
export type RawWords = { readonly title?: unknown; readonly text?: unknown; readonly tags?: unknown; readonly alt?: unknown };

export type Fit =
  | { readonly ok: true; readonly words: WrittenWords }
  /** `fix` is what the editor is told when it is asked once more; a refusal no rewrite cures (a word list) has none */
  | { readonly ok: false; readonly holding: Holding; readonly fix: string | null };

const LINK = /(?:https?:\/\/|www\.)\S+/giu;
const MENTION = /(^|\s)@[\p{L}\p{N}._]+/gu;
const HASHTAG = /#[\p{L}\p{M}\p{N}_]+/gu;
const WRAPPING_QUOTES = /^["'«»“”‘’]+|["'«»“”‘’]+$/gu;
/** How many tags past what was asked for are still kept: more than that reads as stuffing (TikTok's and YouTube's own word). */
const TAGS_PAST_AIM = 2;

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** One line, as a title is: no break, no doubled space, no quotes around it. */
function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim().replace(WRAPPING_QUOTES, '').trim();
}

/** A body: its line breaks kept, never more than one empty line, no space at a line's end. */
function tidyBody(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Words without what a person never asked the editor for: an address, an account's @ name. */
function plain(text: string): string {
  return text.replace(LINK, ' ').replace(MENTION, '$1');
}

/** A YouTube description keeps the first three hashtags it holds, which YouTube shows by the title; the rest go. */
function keepFirstHashtags(text: string, keep: number): string {
  let seen = 0;
  return text.replace(HASHTAG, (tag) => (++seen <= keep ? tag : ''));
}

/** Tags as their platform takes them: cleaned, each once whatever its case, none of them a word never published. */
function cleanTags(raw: unknown, kind: 'hashtags' | 'keywords', most: number): string[] {
  const clean = kind === 'hashtags' ? normalizeHashtag : normalizeYouTubeTag;
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const tag = typeof item === 'string' ? clean(item) : null;
    if (!tag || seen.has(tag.toLowerCase()) || neverWord(tag)) continue;
    seen.add(tag.toLowerCase());
    kept.push(tag);
    if (kept.length === most) break;
  }
  return kept;
}

/** Alt words no longer than the platform takes: cut at a word's end, since they only describe. */
function fitAlt(alt: string, max: number): string {
  if (alt.length <= max) return alt;
  const cut = alt.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * One platform's words, fit or held. `said` is everything said in the clip: a charged word is fit only when the clip
 * says it too.
 */
export function fit(platform: PublishingPlatform, raw: RawWords, said: string): Fit {
  const rules = WRITING[platform];
  const angle = platform === 'youtube' ? /[<>]/g : null;
  const strip = (text: string): string => (angle ? text.replace(angle, '') : text);

  const title = rules.title ? oneLine(strip(plain(asText(raw.title)))) : '';
  let body = tidyBody(strip(plain(asText(raw.text))));
  let tags: string[] = [];
  if (rules.tags.kind === 'hashtags') {
    // hashtags the editor wrote into the body join its list, so each is counted once and sent once
    const inBody = body.match(HASHTAG) ?? [];
    body = tidyBody(body.replace(HASHTAG, ''));
    tags = cleanTags([...(Array.isArray(raw.tags) ? raw.tags : []), ...inBody], 'hashtags', Math.min(rules.tags.max, rules.tags.aim + TAGS_PAST_AIM));
  } else if (rules.tags.kind === 'keywords') {
    body = tidyBody(keepFirstHashtags(body, YOUTUBE_DESCRIPTION_HASHTAGS));
    tags = cleanTags(raw.tags, 'keywords', Math.min(rules.tags.max, rules.tags.aim + TAGS_PAST_AIM));
    while (tags.length > 0 && keywordChars(tags) > YOUTUBE.tagsCharsMax) tags.pop();
  } else {
    body = tidyBody(body.replace(HASHTAG, ''));
  }

  if (rules.title && title === '') return { ok: false, holding: 'empty', fix: 'The title is missing. Write it.' };
  if (body === '') return { ok: false, holding: 'empty', fix: 'The text is missing. Write it.' };
  if (rules.title && title.length > rules.title.max) {
    return { ok: false, holding: 'tooLong', fix: `The title is ${title.length} characters and at most ${rules.title.max} are taken. Write a shorter one that is still a whole thought.` };
  }
  // a body that is too long with its hashtags loses hashtags first, the last ones first
  while (tags.length > 0 && rules.tags.kind === 'hashtags' && measure(sentBody(platform, body, tags), rules.text.measure) > rules.text.max) tags.pop();
  const size = measure(sentBody(platform, body, tags), rules.text.measure);
  if (size > rules.text.max) {
    return { ok: false, holding: 'tooLong', fix: `The text counts ${size} against a limit of ${rules.text.max}. Write a shorter one that is still whole.` };
  }
  // YouTube keeps its three hashtags in the description: they are never among its words
  const words = countWords(body.replace(HASHTAG, ' '));
  if (words > rules.text.words) {
    return {
      ok: false,
      holding: 'tooLong',
      fix: `The text is ${words} words and at most ${rules.text.words} are taken, hashtags not counted. Write fewer words that still say what the clip is about.`,
    };
  }

  const alt = rules.alt ? fitAlt(oneLine(plain(asText(raw.alt))), rules.alt.max) : '';
  const all = [title, body, alt, ...tags].join(' \n ');
  if (neverWord(all)) return { ok: false, holding: 'banned', fix: null };
  if (usesUnsaid(all, said)) {
    return { ok: false, holding: 'unsaid', fix: 'The words speak of a betrayal, a harm or a wrong that nobody in the clip speaks of. Use only what the clip itself says.' };
  }
  return { ok: true, words: { title: rules.title ? title : null, text: body, tags, alt: rules.alt && alt !== '' ? alt : null } };
}

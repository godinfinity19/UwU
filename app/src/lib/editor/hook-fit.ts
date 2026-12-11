import { countWords } from '@/lib/text';

import { findListed, neverWord, usesUnsaid, wordList } from './lexicon';
import type { Holding } from './words';

/**
 * ── A story's hook line, made fit to be burned in or refused (ADR-141 #3) ────
 *
 * The rules of the hook that no model is trusted with, checked in code after the writer wrote and before a second
 * model reads: what the picture can draw, no promise of a link, a tap or a sticker (a story here has none) and no ask
 * for a follow, no word on where to watch next (the room adds that itself, in its own words), the two word lists of
 * the room (`lexicon.ts`), the language the line must be in, and a length bound. Nothing is cut short to fit. Pure
 * and client-safe.
 */

/**
 * How long the writer's line may be: three words at most, the owner's word (2026-12-04), and in characters what the
 * burn pass sets in the 900 pixels between a story's margins in Cairo Bold, two visual lines at most: 48 characters
 * fill both with room to spare.
 */
export const HOOK = { max: 48, words: 3 } as const;

/** How long a line set into a picture may be, in characters and in words: a hook's (`HOOK`) or a thumbnail's (ADR-161). */
export type LineBounds = { readonly max: number; readonly words: number };

/** The languages the room has its own destination words in. Any other spoken language gets the Arabic line (ADR-141 #3). */
export const HOOK_LANGUAGES = ['ar', 'en'] as const;
export type HookLanguage = (typeof HOOK_LANGUAGES)[number];

/** The language a line is written in, from the BCP 47 tag of what was heard: English for English, Arabic for every other. */
export const lineLanguageOf = (spoken: string): HookLanguage => (/^en(?:-|$)/i.test(spoken.trim()) ? 'en' : 'ar');

/** Why a hook was not burned: a holding of the words' own, a promise a story cannot keep, or the wrong language. */
export type HookHolding = Holding | 'promise' | 'language';

export type HookFit =
  | { readonly ok: true; readonly line: string }
  /** `fix` is what the writer is told when it is asked once more; a refusal no rewrite cures (a word list) has none */
  | { readonly ok: false; readonly holding: HookHolding; readonly fix: string | null };

const LINK = /(?:https?:\/\/|www\.)\S+/iu;
const MENTION = /(^|\s)@[\p{L}\p{N}._]+/gu;
const WRAPPING_QUOTES = /^["'«»“”‘’]+|["'«»“”‘’]+$/gu;
/**
 * What the burned picture can draw: letters, digits, white space, Arabic's own marks and Latin's accents, and the
 * punctuation a line needs. An emoji, a symbol or a sign the font has no glyph for would burn in as an empty box.
 */
const UNDRAWABLE = /[^\p{L}\p{N}\sؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ̀-ͯ.,،؛;:!?؟…'"«»“”‘’()%٪\-–]/gu;
const ARABIC_LETTER = /\p{Script=Arabic}/u;
const LATIN_LETTER = /\p{Script=Latin}/u;

/** Words that promise what a story here does not have, or ask the viewer to act: the room's line already asks. */
const PROMISES = wordList(
  [
    'رابط', 'روابط', 'لينك', 'لينكات', 'بايو', 'اضغط', 'اضغطي', 'اضغطوا', 'دوس', 'دوسي', 'دوسوا', 'ستيكر', 'ملصق', 'لايك', 'شير', 'كومنت', 'منشن',
    'تابعنا', 'تابعونا', 'تابعني', 'تابعوني', 'اشتركوا', 'اشتركي',
    'link', 'links', 'bio', 'tap', 'click', 'swipe', 'sticker', 'subscribe',
  ],
  ['اسحب لفوق', 'اسحب لتحت', 'اشترك في القناة', 'follow us', 'follow me', 'follow for', 'like and', 'hit like', 'link in'],
);

/** Where to watch next, said in the line itself: the room's own words say it once, after the line. */
const DESTINATIONS = wordList(
  [],
  [
    'الستوري الجاية', 'الستوري اللي بعدها', 'الستوري التالية', 'القصة الجاية', 'القصة التالية', 'الجزء الجاي', 'الجزء التالي',
    'التكملة في الجاية', 'الحلقة كاملة', 'الحلقة الكاملة', 'الفيديو كامل', 'الفيديو الكامل', 'كاملة بالقناة',
    'next story', 'next part', 'to be continued', 'full episode', 'full video', 'whole episode', 'whole video',
  ],
);

const PROMISE_FIX =
  'The line promises a link, a tap, a swipe or a sticker, or asks the viewer to follow, like, share or subscribe. A story here has no link and no button: write the line with none of these.';
const DESTINATION_FIX = 'The line says where to watch next. Leave that out: the room adds where to watch next after your line, in its own words.';
const UNSAID_FIX = 'The line speaks of a betrayal, a harm or a wrong that nobody in the story speaks of. Use only what the story itself says.';

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The line as it will be burned: what the picture cannot draw gone, no @ name, one line, no quotes around it. */
function drawn(raw: string): string {
  return raw.replace(MENTION, '$1').replace(UNDRAWABLE, ' ').replace(/\s+/gu, ' ').trim().replace(WRAPPING_QUOTES, '').trim();
}

/** Whether the line is in the letters of the language it must be in: Arabic holds Arabic letters, English none. */
function writtenIn(line: string, language: HookLanguage): boolean {
  return language === 'ar' ? ARABIC_LETTER.test(line) : !ARABIC_LETTER.test(line) && LATIN_LETTER.test(line);
}

/**
 * A line as it is about to be burned, or null for one the room never burns: no words left once what the picture
 * cannot draw is gone, an address, a word of the room's never list, or longer than a hook may be. A burn takes the
 * line a page hands back, so what the writer's job already checked is checked again here, where a person's
 * client cannot skip it; the checks that need the story's words (`fitHook`) stayed with the writer.
 */
export function burnableHook(raw: unknown): string | null {
  const text = asText(raw);
  if (LINK.test(text)) return null;
  const line = drawn(text);
  return line !== '' && line.length <= HOOK.max && countWords(line) <= HOOK.words && !neverWord(line) ? line : null;
}

/**
 * The writer's line, fit or refused. `said` is everything said in the story: a charged word is fit only when the
 * story says it too. `bounds` is a hook's unless a thumbnail's words are fitted (ADR-161): the same rules, another size.
 */
export function fitHook(raw: unknown, said: string, language: HookLanguage, bounds: LineBounds = HOOK): HookFit {
  const text = asText(raw);
  // an address is a promise of a link: refused whole rather than cut out of the sentence it stood in
  if (LINK.test(text)) return { ok: false, holding: 'promise', fix: PROMISE_FIX };
  const line = drawn(text);
  if (line === '') return { ok: false, holding: 'empty', fix: 'The line is missing. Write it.' };
  if (neverWord(line)) return { ok: false, holding: 'banned', fix: null };
  if (findListed(line, PROMISES)) return { ok: false, holding: 'promise', fix: PROMISE_FIX };
  if (findListed(line, DESTINATIONS)) return { ok: false, holding: 'promise', fix: DESTINATION_FIX };
  if (usesUnsaid(line, said)) return { ok: false, holding: 'unsaid', fix: UNSAID_FIX };
  if (!writtenIn(line, language)) {
    return { ok: false, holding: 'language', fix: `The line must be written in ${language === 'ar' ? 'Arabic' : 'English'}, in that language's own letters.` };
  }
  if (line.length > bounds.max) {
    return { ok: false, holding: 'tooLong', fix: `The line is ${line.length} characters and at most ${bounds.max} are taken. Write a shorter one that is still a whole thought.` };
  }
  const words = countWords(line);
  if (words > bounds.words) {
    return { ok: false, holding: 'tooLong', fix: `The line is ${words} words and at most ${bounds.words} are taken. Write fewer words that still open the gap.` };
  }
  return { ok: true, line };
}

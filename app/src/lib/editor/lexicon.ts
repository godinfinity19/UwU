/**
 * ── The words the room checks by itself, whatever a model says (ADR-137) ─────
 *
 * Two lists, checked in code after the model has written and before a second model reads:
 *
 *  - `NEVER`: profanity, slurs and words that only humiliate. Never published, even when the speaker says them: a
 *    title is the product's own voice, and platforms age-restrict or remove a post for them
 *    (`docs/research/full-automation-sources.md` §1b).
 *  - `SAID_ONLY`: charged words about being wronged (a betrayal, being sold out, hurt, abandoned, lied to). The
 *    owner's rule (2026-11-25): they are welcome when the clip says them, since they are then its subject, and
 *    refused when it does not, since they would then be an invention. Each group is a meaning: a title may use any
 *    form of it once the clip uses any form of it.
 *
 * Matching is by folded token, so a mark, a letter's shape or an attached particle changes nothing. A word found by
 * mistake only holds a platform's words for a person to read; it never changes what is published without one.
 * Pure and client-safe.
 */

const DIACRITICS = /[ً-ٰٟـ]/g;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

/** Text as it is compared: lower case, marks and the tatweel dropped, the alef, yaa, hamza seats and taa marbuta each one letter. */
export function fold(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(NOT_WORD, ' ')
    .trim();
}

/** Particles Arabic writes attached to the front of a word, longest first. */
const PREFIXES = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'يا', 'و', 'ف', 'ب', 'ل', 'ك'] as const;
/** Pronouns and endings attached to its end, longest first. */
const SUFFIXES = ['كم', 'هم', 'ها', 'نا', 'ين', 'ون', 'ات', 'كو', 'ك', 'ه', 'ي'] as const;
const STEM_MIN = 3;

/** A token and what is left of it without one attached particle, one ending, or both. */
function forms(token: string): string[] {
  const fronts = [token];
  for (const prefix of PREFIXES) {
    if (token.startsWith(prefix) && token.length - prefix.length >= STEM_MIN) {
      fronts.push(token.slice(prefix.length));
      break;
    }
  }
  const all = [...fronts];
  for (const front of fronts) {
    for (const suffix of SUFFIXES) {
      if (front.endsWith(suffix) && front.length - suffix.length >= STEM_MIN) {
        all.push(front.slice(0, -suffix.length));
        break;
      }
    }
  }
  return all;
}

// The lists hold words nobody wants to read: they are here so that no clip is ever published with them. Only words
// that are an insult wherever they stand are listed. A word that is also an ordinary one (an animal's name, "low",
// "curse", a first name) is left to the second reader, who reads the sentence: listed here, it would hold every
// title of a clip about dogs.
const NEVER_WORDS = [
  // Arabic, as said in Egypt, the Levant and the Gulf
  'شرموط', 'شرموطه', 'شراميط', 'عرص', 'معرص', 'عاهره', 'عاهر', 'قحبه', 'قحاب', 'منيوك', 'منيك', 'متناك', 'متناكه', 'نيك', 'ينيك', 'كسمك', 'كسم', 'كسامك',
  'خول', 'خولات', 'لبوه', 'ديوث', 'حقير', 'حقيره', 'سافل', 'سافله',
  // English
  'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bullshit', 'bitch', 'bitches', 'bastard', 'asshole', 'pussy', 'cunt', 'slut', 'whore',
  'retard', 'retarded', 'dumbass', 'nigger', 'nigga', 'faggot', 'tranny', 'kike', 'spic', 'chink',
] as const;

const NEVER_PHRASES = ['ابن الكلب', 'بنت الكلب', 'ابن الوسخه', 'ابن المتناكه', 'ابن الشرموطه', 'ابن العاهره', 'يلعن ابو', 'كس ام', 'son of a bitch', 'piece of shit'] as const;

/** A list the room checks words against: single words by their folded forms, and phrases as they are folded. */
export type WordList = { readonly words: ReadonlySet<string>; readonly phrases: readonly string[] };

/** A list from words and phrases as a person writes them. */
export function wordList(words: readonly string[], phrases: readonly string[] = []): WordList {
  return { words: new Set(words.map(fold)), phrases: phrases.map(fold) };
}

/**
 * A word or a phrase of the list in the text, as it is folded, or null. A word is found under one attached particle
 * or ending (والرابط is رابط); a phrase only whole, between spaces.
 */
export function findListed(text: string, list: WordList): string | null {
  const folded = fold(text);
  if (folded === '') return null;
  const padded = ` ${folded} `;
  for (const phrase of list.phrases) if (padded.includes(` ${phrase} `)) return phrase;
  for (const token of folded.split(' ')) {
    for (const form of forms(token)) if (list.words.has(form)) return form;
  }
  return null;
}

const NEVER = wordList(NEVER_WORDS, NEVER_PHRASES);

/** A meaning the clip must hold before a title may use it: the stems its forms begin with, and the phrases that say it. */
type Charged = { readonly stems: readonly string[]; readonly phrases: readonly string[] };

const SAID_ONLY: readonly Charged[] = [
  // betrayed: خانك، خيانة، خاين، غدر
  { stems: ['خان', 'خون', 'خيان', 'خاين', 'غدر', 'غدار', 'betray', 'backstab'], phrases: ['cheated on', 'cheating on'] },
  // sold out: باعك
  { stems: ['باعك', 'باعني', 'باعوك', 'باعوني', 'باعها', 'بايعك', 'بايعني'], phrases: ['sold you out', 'sold me out'] },
  // hurt: أذاك، جرحك، وجعك، كسرك
  { stems: ['اذاك', 'اذاني', 'اذوك', 'اذوني', 'ياذيك', 'بياذيك', 'جرحك', 'جرحني', 'جرحوك', 'وجعك', 'وجعني', 'كسرك', 'كسرني'], phrases: ['hurt you', 'hurt me', 'broke you', 'broke your heart'] },
  // left: سابك، هجرك، اتخلى عنك
  { stems: ['سابك', 'سابني', 'سابوك', 'سابوني', 'هجرك', 'هجرني', 'اتخلي', 'تخلي', 'abandon'], phrases: ['left you', 'left me', 'walked away from you'] },
  // lied to: كذب عليك
  { stems: ['كذب', 'كداب', 'كذاب', 'بيكذب', 'بتكذب', 'ضحك عليك', 'خدعك', 'خدعني', 'deceiv'], phrases: ['lied to you', 'lied to me', 'ضحك عليك', 'ضحك عليا'] },
  // wronged: ظلمك
  { stems: ['ظلمك', 'ظلمني', 'ظلموك', 'ظلموني', 'مظلوم', 'ظالم', 'wronged'], phrases: ['did you wrong'] },
  // used: استغلك
  { stems: ['استغلك', 'استغلني', 'استغلوك', 'بيستغلك'], phrases: ['used you', 'using you'] },
] as const;

const CHARGED: readonly Charged[] = SAID_ONLY.map((group) => ({ stems: group.stems.map(fold), phrases: group.phrases.map(fold) }));

/** A word or a phrase of `NEVER` in the text, as it is folded, or null. */
export function neverWord(text: string): string | null {
  return findListed(text, NEVER);
}

/** Whether folded text holds one of a charged meaning's forms: a token that begins with a stem, or one of its phrases. */
function holds(folded: string, group: Charged): boolean {
  if (group.phrases.some((phrase) => ` ${folded} `.includes(` ${phrase}`))) return true;
  return folded.split(' ').some((token) => forms(token).some((form) => group.stems.some((stem) => !stem.includes(' ') && form.startsWith(stem))));
}

/**
 * Whether the words use a charged meaning the clip never does. `said` is everything said in the clip. A clip with
 * nothing said (music, silence) holds no charged meaning at all.
 */
export function usesUnsaid(words: string, said: string): boolean {
  const written = fold(words);
  if (written === '') return false;
  const spoken = fold(said);
  return CHARGED.some((group) => holds(written, group) && !holds(spoken, group));
}

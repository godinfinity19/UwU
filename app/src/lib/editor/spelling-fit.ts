import { fold, neverWord } from './lexicon';
import type { ClipLine } from './clip-lines';

/**
 * ── A caption's misspelt words, put right or left as heard ──────────────────
 *
 * The recogniser hears an Egyptian sentence right and writes some of its words wrong: «بالكراءة» for «بالقراءة». A
 * model that hears the same sound says which words those are (`caption-spelling.ts`), and this is what no model is
 * trusted with: a correction is made only when it names words the line holds, stays within a few letters of how they
 * sound, and changes no digit, no script, no negation and no vowel mark alone. An answer that would rewrite much of a
 * clip is not a correction and is refused whole. In doubt a word stays as it was heard. Pure and client-safe.
 */

/** A line of a clip that a correction changed: its number and its text as it is now drawn. */
export type CorrectedLine = { readonly i: number; readonly text: string };

export type Corrected = {
  /** the changed lines alone, in the clip's order */
  readonly lines: readonly CorrectedLine[];
  /** how many corrections were made, and how many the room refused */
  readonly corrected: number;
  readonly refused: number;
};

/** The longest run of words one correction may name: a phrase cut in the wrong places is three words at most. */
export const WORDS_A_CORRECTION = 3;
/**
 * How much of a word may differ from how it was heard, once letters that sound alike are one letter. Measured on 150
 * open Egyptian sentences (FLEURS): 208 of the 212 words our recogniser misspelt are within it, and 1 of every 116 pairs
 * of words that have nothing to do with each other.
 */
const FARTHEST = 0.4;
/** The largest share of a clip's words a correction may change: a hearing worse than this is not put right by spelling. */
const LARGEST_SHARE = 1 / 3;
/** Far more corrections than four minutes of speech need. */
const CORRECTIONS_MAX = 200;

/** Letters an Egyptian ear or the recogniser takes for one another, each group written as its first letter. */
const ALIKE = ['كق', 'دذزضظ', 'سصث', 'تط', 'هح', 'اع'] as const;
const SOUND_OF: ReadonlyMap<string, string> = new Map(ALIKE.flatMap((group) => [...group].map((letter) => [letter, group.charAt(0)] as const)));

const LONG_VOWELS: ReadonlySet<string> = new Set('اوي');
const ARTICLE = 'ال';

/** Words that turn a sentence into its opposite: a correction neither adds one nor takes one away. */
const NEGATIONS: ReadonlySet<string> = new Set(['لا', 'لأ', 'ما', 'مش', 'مو', 'لم', 'لن', 'ليس', 'غير', 'no', 'not', 'never'].map(fold));

const EDGES = /^([^\p{L}\p{N}\p{M}]*)(.*?)([^\p{L}\p{N}\p{M}]*)$/su;
/** Words of letters and their marks alone, an apostrophe or a hyphen inside one: what a caption's picture draws. */
const PLAIN_WORDS = /^[\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+)*$/u;
const ARABIC = /\p{Script=Arabic}/u;
const LATIN = /\p{Script=Latin}/u;

const wordsOf = (text: string): string[] => text.split(/\s+/u).filter(Boolean);
/** Words as they sound, run together: the shape two spellings of one sound share. */
const soundOf = (text: string): string => [...fold(text).replace(/ /g, '')].map((letter) => SOUND_OF.get(letter) ?? letter).join('');

/** What a letter is worth in telling two words apart: a long vowel, written or left out by habit, is half a letter. */
const weightOf = (letter: string): number => (LONG_VOWELS.has(letter) ? 0.5 : 1);
const exchange = (from: string, to: string): number => (from === to ? 0 : Math.max(weightOf(from), weightOf(to)));

/** How many letters, by their weight, must be added, dropped or changed to turn one word into another. */
function distance(from: string, to: string): number {
  let row = [0];
  for (const letter of to) row.push((row.at(-1) ?? 0) + weightOf(letter));
  for (const heard of from) {
    const next = [(row[0] ?? 0) + weightOf(heard)];
    [...to].forEach((letter, at) => {
      const changed = (row[at] ?? 0) + exchange(heard, letter);
      next.push(Math.min(changed, (row[at + 1] ?? 0) + weightOf(heard), (next[at] ?? 0) + weightOf(letter)));
    });
    row = next;
  }
  return row.at(-1) ?? 0;
}

/**
 * Whether two spellings could be of one sound: a word of two letters must sound the same, a longer one nearly. The
 * article both begin with says nothing of how alike they are, so it is left out.
 */
export function soundsNear(heard: string, right: string): boolean {
  const both = [soundOf(heard), soundOf(right)];
  const [from = '', to = ''] = both.every((sound) => sound.startsWith(ARTICLE)) ? both.map((sound) => sound.slice(ARTICLE.length)) : both;
  const longest = Math.max(from.length, to.length);
  if (from === '' || to === '') return false;
  return longest < 3 ? from === to : distance(from, to) / longest <= FARTHEST;
}

const negationsIn = (text: string): number => fold(text).split(' ').filter((word) => NEGATIONS.has(word)).length;
/** The letters of a run of words without their vowel marks, which a caption shows as they were heard. */
const lettersOf = (text: string): string => text.normalize('NFC').replace(/\p{M}/gu, '');
const sameScript = (heard: string, right: string): boolean => ARABIC.test(heard) === ARABIC.test(right) && LATIN.test(heard) === LATIN.test(right);

type Correction = { readonly line: number; readonly heard: readonly string[]; readonly right: string };

/** A correction as the model named it, or null for one that is not a respelling of a few words. */
function correctionOf(raw: unknown): Correction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { line, heard, right } = raw as { line?: unknown; heard?: unknown; right?: unknown };
  if (typeof line !== 'number' || typeof heard !== 'string' || typeof right !== 'string') return null;
  const [from, to] = [wordsOf(heard).map((word) => EDGES.exec(word)?.[2] ?? ''), wordsOf(right).join(' ')];
  const said = from.join(' ');
  const isRespelling =
    [said, to].every((words) => PLAIN_WORDS.test(words) && wordsOf(words).length <= WORDS_A_CORRECTION) &&
    lettersOf(said) !== lettersOf(to) && sameScript(said, to) && negationsIn(said) === negationsIn(to) && soundsNear(said, to);
  return isRespelling ? { line, heard: from, right: to } : null;
}

/** A word of a line with the marks on either side of it, and whether a correction already wrote it. */
type Word = { readonly before: string; readonly word: string; readonly after: string; readonly isNew: boolean };

function parsed(text: string): Word[] {
  return wordsOf(text).map((run) => {
    const [, before = '', word = '', after = ''] = EDGES.exec(run) ?? [];
    return { before, word, after, isNew: false };
  });
}
const written = (words: readonly Word[]): string => words.map(({ before, word, after }) => before + word + after).join(' ');

/** The line's words with every place the correction names put right; the words it does not name are the same. */
function putRight(words: readonly Word[], { heard, right }: Correction): { readonly words: Word[]; readonly changed: number } {
  const made: Word[] = [];
  let changed = 0;
  for (let at = 0; at < words.length; ) {
    const here = words.slice(at, at + heard.length);
    if (here.length === heard.length && here.every(({ word, isNew }, k) => !isNew && word === heard[k])) {
      made.push({ before: here[0]?.before ?? '', word: right, after: here.at(-1)?.after ?? '', isNew: true });
      changed += heard.length;
      at += heard.length;
    } else {
      made.push(...words.slice(at, at + 1));
      at += 1;
    }
  }
  return { words: made, changed };
}

/** A clip's caption lines with the corrections a model named, each made only when it is one (see the head of this file). */
export function correctedLines(lines: readonly ClipLine[], named: unknown): Corrected {
  const asked = (Array.isArray(named) ? named : []).slice(0, CORRECTIONS_MAX);
  const texts = new Map(lines.map(({ i, text }) => [i, { heard: text, words: parsed(text) }] as const));
  let [corrected, changedWords] = [0, 0];
  for (const raw of asked) {
    const correction = correctionOf(raw);
    const line = correction && texts.get(correction.line);
    if (!correction || !line) continue;
    const { words, changed } = putRight(line.words, correction);
    if (changed === 0 || (neverWord(written(words)) && !neverWord(line.heard))) continue;
    texts.set(correction.line, { ...line, words });
    corrected += 1;
    changedWords += changed;
  }
  const spoken = lines.reduce((sum, { text }) => sum + wordsOf(text).length, 0);
  if (changedWords > spoken * LARGEST_SHARE) return { lines: [], corrected: 0, refused: asked.length };
  const changedLines = lines.flatMap(({ i }) => {
    const line = texts.get(i);
    return line?.words.some(({ isNew }) => isNew) ? [{ i, text: written(line.words) }] : [];
  });
  return { lines: changedLines, corrected, refused: asked.length - corrected };
}

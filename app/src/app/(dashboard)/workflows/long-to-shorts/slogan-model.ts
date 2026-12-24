/**
 * How the header's sentence becomes its slogan: which words of the sentence are the slogan's, and how each of them
 * travels to its place there. Pure: the component measures the page, this decides.
 */

/** one word of the slogan, and the comma that follows it there ('' when none does) */
export type SloganWord = { readonly word: string; readonly comma: string };

/** a run of the sentence; `word` is the place in the slogan of the word it is, null for the words that leave */
export type SloganPart = { readonly text: string; readonly word: number | null };

/** where a drawn word stands on the screen, and the size of its type */
export type WordBox = { readonly left: number; readonly top: number; readonly height: number; readonly fontSize: number };

/** where a word of the slogan starts from, counted from its own place, with a top-left transform origin */
export type Flight = { readonly x: number; readonly y: number; readonly scale: number };

const LETTER = /[\p{L}\p{M}]/u;

export function sloganWords(slogan: string): SloganWord[] {
  return slogan
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const comma = /[,،]$/u.exec(token)?.[0] ?? '';
      return { word: token.slice(0, token.length - comma.length), comma };
    });
}

/** Where `word` first stands whole in `text` from `start` on, -1 when it does not; both already lower case. */
function wholeWordAt(text: string, word: string, start: number): number {
  for (let at = text.indexOf(word, start); at !== -1; at = text.indexOf(word, at + 1)) {
    if (!LETTER.test(text[at - 1] ?? '') && !LETTER.test(text[at + word.length] ?? '')) return at;
  }
  return -1;
}

/** The sentence cut at the slogan's words, in their order; one plain part when any of them is not in it. */
export function sloganParts(lede: string, slogan: string): SloganPart[] {
  const lower = lede.toLowerCase();
  const parts: SloganPart[] = [];
  let end = 0;
  for (const [index, { word }] of sloganWords(slogan).entries()) {
    const at = wholeWordAt(lower, word.toLowerCase(), end);
    if (at === -1) return [{ text: lede, word: null }];
    if (at > end) parts.push({ text: lede.slice(end, at), word: null });
    end = at + word.length;
    parts.push({ text: lede.slice(at, end), word: index });
  }
  if (end < lede.length) parts.push({ text: lede.slice(end), word: null });
  return parts;
}

/**
 * The transform that draws a word at `to` as it stood at `from`: the size it had, its left edge, and the middle of
 * its line. The scale is the ratio of the type sizes, never of the heights: line heights differ between the steps.
 */
export function flightOf(from: WordBox, to: WordBox): Flight {
  if (to.fontSize === 0 || to.height === 0) return { x: 0, y: 0, scale: 1 };
  const scale = from.fontSize / to.fontSize;
  return { x: from.left - to.left, y: from.top + from.height / 2 - (to.top + (to.height * scale) / 2), scale };
}

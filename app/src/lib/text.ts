/** The longest line a message detail carries — room for a reason, never for a page of HTML. */
const LINE_LIMIT = 200

/**
 * The first line of `text`, at most 200 characters (plus an ellipsis) — what
 * a database or an engine said, fit for a toast or a column. A remote error
 * body can be a whole HTML page; this is the one place that decides how much
 * of it is kept.
 */
export function oneLine(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? ''
  return line.length > LINE_LIMIT ? `${line.slice(0, LINE_LIMIT)}…` : line
}

/** FIRST STRONG ISOLATE … POP DIRECTIONAL ISOLATE (U+2068 … U+2069): the plain-text form of `<bdi>`. */
const FSI = '⁨'
const PDI = '⁩'

/**
 * `text` as one isolated run, so it keeps its own reading order wherever the
 * string is dropped — an English workflow name inside an Arabic sentence, or a
 * signed number whose sign would otherwise jump to the far side of its digits
 * (`format.ts`). For text that ends up as a plain string (a dialog body, a
 * toast); in JSX, `<bdi>` does the same.
 */
export function isolate(text: string): string {
  return `${FSI}${text}${PDI}`
}

/** A name cut into what a reader sees as one character each: a letter with its marks, a flag, an emoji. */
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' })
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]/u

/**
 * The one character a painted face shows for a name (`data-initial`): its first letter or digit, kept whole (a letter
 * with its marks, a letter beyond the first plane), upper-cased by the same rule on the server and in every browser
 * (`toLocaleUpperCase` follows the browser's language, so a Turkish browser would draw another letter than the server
 * rendered); `?` when the name has no letter or digit.
 */
export function initialOf(name: string): string {
  for (const { segment } of GRAPHEMES.segment(name)) {
    if (LETTER_OR_DIGIT.test(segment)) return segment.toUpperCase()
  }
  return '?'
}

/**
 * How many words `text` holds as a reader counts them: the runs between spaces that carry a letter or a digit, so a
 * dash, an ellipsis or a lone mark is no word, and a joined name (AES-256-GCM, «اللي») is one. The same count in
 * both scripts, on the server and in every browser.
 */
export function countWords(text: string): number {
  return text.split(/\s+/u).filter((run) => /[\p{L}\p{N}]/u.test(run)).length
}

/**
 * `text` cut into its sentences, each keeping its full stop (or `!`, `?`, `؟`).
 * A heading made of short sentences is laid out one unbreakable sentence at a
 * time, so a line ends between sentences rather than inside one — the hero's
 * "Install a workflow. Watch / it run." left "it run." alone on a tablet.
 */
export function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?؟])\s+/).filter((sentence) => sentence.length > 0)
}

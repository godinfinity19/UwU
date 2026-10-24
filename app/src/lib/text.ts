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

/**
 * `text` cut into its sentences, each keeping its full stop (or `!`, `?`, `؟`).
 * A heading made of short sentences is laid out one unbreakable sentence at a
 * time, so a line ends between sentences rather than inside one — the hero's
 * "Install a workflow. Watch / it run." left "it run." alone on a tablet.
 */
export function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?؟])\s+/).filter((sentence) => sentence.length > 0)
}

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

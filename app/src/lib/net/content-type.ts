/**
 * How long the type of a body may be.
 *
 * Whoever posts a form chooses the words that stand between its parts, and says them in its type. A reader looks
 * through the whole body for them, and once they are longer than some 250 letters that takes their number times the
 * body's: 2 MB of one letter, looked through for 8,000 of the same, held the thread for five seconds. Next reads a form
 * posted at any page this way (undici's `formData`), before it knows of any action.
 *
 * The type is measured whole, and not by the words one reader finds in it: another may find longer ones.
 */

/** The form's name, the longest boundary there may be in quotes (70 letters, RFC 2046 5.1.1), and a charset. */
export const CONTENT_TYPE_MAX = 128

export const isTypeTooLong = (type: string | null | undefined): boolean =>
  (type?.length ?? 0) > CONTENT_TYPE_MAX

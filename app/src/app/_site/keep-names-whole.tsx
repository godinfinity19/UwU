import { Fragment, type ReactNode } from 'react';

/**
 * A name built of parts joined by hyphens, starting with a capital or a digit:
 * AES-256-GCM, HTTP-01. A browser may break a line after any hyphen, and inside
 * such a name the break reads as two words — in Arabic, as two Latin words in
 * the wrong order.
 */
const JOINED_NAME = /([A-Z0-9][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+)/;

/** `text` with every hyphen-joined name kept on one line; the rest of the text wraps as usual. */
export function keepNamesWhole(text: string): ReactNode {
  const parts = text.split(JOINED_NAME);
  if (parts.length === 1) return text;
  // split with a capture group alternates: text, name, text, name, … so the odd parts are the names
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

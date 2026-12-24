import 'server-only';

import { createHash } from 'node:crypto';

/**
 * ── A start's key (ADR-202) ─────────────────────────────────────────────────
 *
 * The media service begins one run for each key (`addons/media/uwu_media/starts.py`), so a start asked for again under
 * its key is the run it began the first time, or its first run if it began none. The key is made of what names the
 * start and nothing drawn at random: a second press, another tab or the next minute of an automation makes the same
 * key again with nothing kept in between.
 *
 * What names a start is its caller's: whose it is, what it is of, and which start of it this is. A start a person may
 * mean twice also names the last run known of the same thing, so the start after that one is another.
 */

export type StartKey = `start-${string}`;

/** Hexadecimal digits of the digest a key keeps: 128 bits, as many as a UUID holds. */
const KEY_DIGITS = 32;

export function startKey(...names: readonly unknown[]): StartKey {
  return `start-${createHash('sha256').update(JSON.stringify(names)).digest('hex').slice(0, KEY_DIGITS)}`;
}

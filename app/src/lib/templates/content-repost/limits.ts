/**
 * ── The most clips or stories one run holds ────────────────────────────────
 *
 * Client-safe: no zod, no server import. The number is kept in the database too (`0020`, `0029`) and in the media
 * service's names of a run's files (`addons/media/uwu_media/runs.py`); `limits.test.ts` holds them to this one.
 */

/** A clip's number is one digit in its file's name, so a tenth is a change of those names too. */
export const CLIPS_PER_RUN_MAX = 9;

/** A clip's number in a file's name, as a pattern's part. */
export const CLIP_NUMBER_PATTERN = `[1-${CLIPS_PER_RUN_MAX}]`;

/** Whether this numbers a clip of a run. */
export function isClipNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= CLIPS_PER_RUN_MAX;
}

/**
 * ── What a field with a hard limit keeps, and how its meter reads (ADR-124) ──
 *
 * The rules under DesignBookmark's Letter Limit, apart from its drawing, so they are tested: a field keeps what fits
 * and throws out what does not, from the end, never cutting a letter made of two code units in half (an emoji, a
 * letter outside the basic plane); the meter is calm, near its limit, or full. Counting is the field's own: code
 * units, as the browser's `maxLength` and the server's checks count them.
 */

export type Fit = {
  /** what the field keeps */
  readonly kept: string;
  /** what it threw out, in order */
  readonly cut: string;
};

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

/** What fits in `max`, and what is thrown out of the end. */
export function fitToLimit(next: string, max: number): Fit {
  if (next.length <= max) return { kept: next, cut: '' };
  let end = Math.max(0, max);
  if (end > 0 && isHighSurrogate(next.charCodeAt(end - 1))) end -= 1;
  return { kept: next.slice(0, end), cut: next.slice(end) };
}

export type MeterState = 'calm' | 'near' | 'full';

/**
 * How many letters left counts as near: the reference's ten, or a twentieth of a long limit, so a 2,200-letter
 * caption warns before its last line and a 100-letter title at ten.
 */
export function nearAt(max: number): number {
  return Math.max(10, Math.ceil(max / 20));
}

export function meterState(length: number, max: number): MeterState {
  const left = max - length;
  if (left <= 0) return 'full';
  return left <= nearAt(max) ? 'near' : 'calm';
}

/** The letters a refusal throws, as the eye sees them: no spaces, and never more than a handful at once. */
export function lettersToThrow(cut: string, most = 24): string[] {
  return Array.from(cut)
    .filter((letter) => letter.trim() !== '')
    .slice(0, most);
}

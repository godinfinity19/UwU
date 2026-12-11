import type { WordsBand } from './styles';

/**
 * ── Where a thumbnail's words are set, and how large (ADR-161) ─────────────
 *
 * The typesetter's arithmetic, apart from any font: the words a clip's idea carries (`concept.ts`) are set by us, never
 * painted, so every letter is the one the room passed. One line, or two balanced ones when that sets them larger, as
 * large as the picture's width and a ceiling allow, centred, inside the area every platform leaves clear: below the
 * top eighth (a 3:4 profile grid crops it, a platform lays its name there) and above the bottom fifth (its buttons and
 * caption). Words that would be set below a floor are refused rather than shrunk: unreadable on a phone's grid is no
 * thumbnail. The page measures with its own font (`measure`) and draws what this returns. Pure and client-safe.
 */

/** The area a thumbnail keeps clear, as parts of its height (top, bottom) and its width (each side). */
export const THUMBNAIL_SAFE = { top: 0.125, bottom: 0.2, side: 0.06 } as const;

/** How large the letters may be, as parts of the picture's height: the ceiling keeps the face the subject. */
const SIZE = { ceiling: 0.085, floor: 0.04 } as const;
const LEADING = 1.15;
/** The gap between the clear area's edge and the words, as a part of the picture's height. */
const MARGIN = 0.02;
/** A larger arrangement must win by more than this many pixels: on a tie, fewer lines read faster. */
const TIE = 1;

/** The size, in pixels, at which `Measure` gives a line's width: linear in size for every font a page draws with. */
export const MEASURED_AT = 100;
export type Measure = (line: string) => number;

export type WordsLayout = {
  /** the letters' size in pixels */
  readonly size: number;
  readonly lines: readonly string[];
  /** where each line is centred: across, and down, one per line */
  readonly x: number;
  readonly centres: readonly number[];
};

/** Every way to set the words: on one line, or broken into two at each space. */
function arrangements(words: readonly string[]): readonly (readonly string[])[] {
  const all: string[][] = [[words.join(' ')]];
  for (let k = 1; k < words.length; k += 1) all.push([words.slice(0, k).join(' '), words.slice(k).join(' ')]);
  return all;
}

/** The words set into a picture of this size, or null for words too long to be read. */
export function layoutWords(text: string, band: WordsBand, picture: { readonly width: number; readonly height: number }, measure: Measure): WordsLayout | null {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return null;
  const room = picture.width * (1 - 2 * THUMBNAIL_SAFE.side);
  const ceiling = picture.height * SIZE.ceiling;
  let best: { readonly lines: readonly string[]; readonly size: number } | null = null;
  for (const lines of arrangements(words)) {
    const widest = Math.max(...lines.map((line) => measure(line) / MEASURED_AT));
    const size = widest > 0 ? Math.min(ceiling, room / widest) : ceiling;
    if (!best || size > best.size + TIE) best = { lines, size };
  }
  if (!best || best.size < picture.height * SIZE.floor) return null;
  const size = Math.floor(best.size);
  const lineHeight = size * LEADING;
  const block = lineHeight * best.lines.length;
  const margin = picture.height * MARGIN;
  const top = band === 'top' ? picture.height * THUMBNAIL_SAFE.top + margin : picture.height * (1 - THUMBNAIL_SAFE.bottom) - margin - block;
  return { size, lines: best.lines, x: picture.width / 2, centres: best.lines.map((_, i) => top + lineHeight * (i + 0.5)) };
}

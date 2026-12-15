import type { WordsBand } from './styles';

/**
 * ── Where a thumbnail's words are set, and how large (ADR-161) ─────────────
 *
 * The typesetter's arithmetic, apart from any font: the words a clip's idea carries (`concept.ts`) are set by us, never
 * painted, so every letter is the one the room passed. One line, or two balanced ones when that sets them larger, as
 * large as the picture's width and a ceiling allow, centred, inside the middle square a feed crops a vertical picture
 * to (rows 420 to 1500 of 1920 on Instagram's grid) and clear of the top and bottom fifths, where a platform lays its
 * name, its buttons and its caption (BUG-55). Words that would be set below a floor are refused rather than shrunk:
 * unreadable on a phone's grid is no thumbnail. A page measures with its own font (`measure`) and draws what this
 * returns; the media service sets a clip's thumbnail by the same numbers (`addons/media/uwu_media/clips/thumb.py`),
 * which a test holds equal, and moves the words to the other band when the painted face sits under the one asked for
 * (`band_for`, ADR-167), which a page has no face finder to do. Pure and client-safe.
 */

/**
 * Where the words' block sits, as parts of the picture's height: `top` from here down, `lower` ending here. The
 * painter is told to keep the same bands calm (`paint.ts`).
 */
export const THUMBNAIL_BANDS = { top: 0.24, lower: 0.76 } as const;
/** The part of the picture's width the words keep clear on each side. */
export const THUMBNAIL_SIDE = 0.06;
/** How large the letters may be, as parts of the picture's height: the ceiling keeps the face the subject. */
export const THUMBNAIL_SIZE = { ceiling: 0.085, floor: 0.04 } as const;
export const THUMBNAIL_LEADING = 1.15;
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
  const room = picture.width * (1 - 2 * THUMBNAIL_SIDE);
  const ceiling = picture.height * THUMBNAIL_SIZE.ceiling;
  let best: { readonly lines: readonly string[]; readonly size: number } | null = null;
  for (const lines of arrangements(words)) {
    const widest = Math.max(...lines.map((line) => measure(line) / MEASURED_AT));
    const size = widest > 0 ? Math.min(ceiling, room / widest) : ceiling;
    if (!best || size > best.size + TIE) best = { lines, size };
  }
  if (!best || best.size < picture.height * THUMBNAIL_SIZE.floor) return null;
  const size = Math.floor(best.size);
  const lineHeight = size * THUMBNAIL_LEADING;
  const block = lineHeight * best.lines.length;
  const top = band === 'top' ? picture.height * THUMBNAIL_BANDS.top : picture.height * THUMBNAIL_BANDS.lower - block;
  return { size, lines: best.lines, x: picture.width / 2, centres: best.lines.map((_, i) => top + lineHeight * (i + 0.5)) };
}

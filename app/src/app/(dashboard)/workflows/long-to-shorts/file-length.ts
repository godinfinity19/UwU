import type { ByteSource } from '@/lib/templates/content-repost/source-file';

/**
 * ── How long a video file is, read from its header (ADR-173) ────────────────
 *
 * An MP4 (or MOV) file is a row of boxes, each starting with its size and its four-letter name. The length is in the
 * `mvhd` box inside `moov`, wherever `moov` sits (first, or after the media itself), so only the headers on the way
 * are read, a few bytes each, however big the file. Not a `<video>` element: the page's `media-src 'self'` refuses a
 * file's blob address. Client-safe.
 */

/** A box header: 8 bytes, or 16 when the size is 64 bits wide. */
const HEADER = 16;
/** As much of `mvhd` as either of its versions needs. */
const MOVIE_HEADER = 32;
/** A real file holds a handful of boxes; a longer walk is a damaged or hostile one. */
const MOST_BOXES = 1000;

type Range = { readonly from: number; readonly to: number };
type Walk = { boxes: number };

async function bytesAt(file: ByteSource, from: number, length: number): Promise<DataView> {
  return new DataView(await (await file.slice(from, from + length)).arrayBuffer());
}

function nameAt(view: DataView, at: number): string {
  return String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
}

/** Where the first box of this name keeps its content among the boxes in `range`; null when there is none. */
async function boxNamed(file: ByteSource, range: Range, name: string, walk: Walk): Promise<Range | null> {
  let at = range.from;
  while (at + 8 <= range.to) {
    walk.boxes += 1;
    if (walk.boxes > MOST_BOXES) return null;
    const view = await bytesAt(file, at, Math.min(HEADER, range.to - at));
    let size = view.getUint32(0);
    let header = 8;
    if (size === 1) {
      if (view.byteLength < HEADER) return null;
      size = Number(view.getBigUint64(8));
      header = HEADER;
    } else if (size === 0) {
      size = range.to - at;
    }
    // smaller than its own header, or past the end of what holds it: damaged or cut short
    if (size < header || at + size > range.to) return null;
    if (nameAt(view, 4) === name) return { from: at + header, to: at + size };
    at += size;
  }
  return null;
}

/** `mvhd`: version and flags, two dates, the timescale (units a second), the duration. Version 1 has 64-bit fields. */
async function lengthIn(file: ByteSource, movie: Range): Promise<number | null> {
  const view = await bytesAt(file, movie.from, Math.min(MOVIE_HEADER, movie.to - movie.from));
  const version = view.getUint8(0);
  if (version > 1) return null;
  const wide = version === 1;
  if (view.byteLength < (wide ? 32 : 20)) return null;
  const timescale = view.getUint32(wide ? 20 : 12);
  const duration = wide ? Number(view.getBigUint64(24)) : view.getUint32(16);
  // all ones says "unknown", and nought says nothing either (a fragmented file keeps its length elsewhere)
  const unknown = wide ? view.getUint32(24) === 0xffffffff && view.getUint32(28) === 0xffffffff : duration === 0xffffffff;
  if (timescale === 0 || duration === 0 || unknown) return null;
  return Math.round((duration / timescale) * 1000);
}

/** The file's length in milliseconds, or null when its header does not say it (another container, a damaged file). */
export async function readDurationMs(file: ByteSource): Promise<number | null> {
  try {
    const walk: Walk = { boxes: 0 };
    const moov = await boxNamed(file, { from: 0, to: file.size }, 'moov', walk);
    const mvhd = moov && (await boxNamed(file, moov, 'mvhd', walk));
    return mvhd ? await lengthIn(file, mvhd) : null;
  } catch {
    // a header too short for what it claims, or a file that can no longer be read
    return null;
  }
}

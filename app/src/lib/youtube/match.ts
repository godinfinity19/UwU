import type { FileFacts, FindRefusal } from '@/lib/templates/content-repost/find';

/**
 * ── Which video of a channel a file is ──────────────────────────────────────
 *
 * The owner brings the file they uploaded, or the download of YouTube Studio, which is another encode (another size,
 * the same length) named after the title. So a video of the very size is the file; failing that, one as long whose
 * title is in the file's name; and a length alone is never taken. Titles are compared by their keys, never by
 * likeness. Pure and free of zod: the search judges a page of videos at a time with it.
 */

/** How far apart two lengths may be and be one video: the media service's `MOST_DURATION_GAP_MS` (`clips/verify.py`). */
export const DURATION_TOLERANCE_MS = 1000;

/** The most Studio matches worth carrying from page to page: two already refuse. */
const STUDIO_KEPT = 2;

const EXTENSION = /\.[A-Za-z0-9]{1,5}$/;
/** The number a second download of the same file is given: `name (1).mp4`. */
const COPY_NUMBER = / \(\d+\)$/;

export type MatchKind = 'size' | 'studio' | 'length';

/** A title as it is compared: its letters and digits alone, one spelling of each, in lower case. */
export function titleKey(text: string): string {
  return text
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** The keys a file name may be a title under: its stem, and the stem without a copy's number. Never an empty one. */
export function fileTitleKeys(name: string): string[] {
  const stem = name.replace(EXTENSION, '');
  const keys = [stem, stem.replace(COPY_NUMBER, '')].map(titleKey).filter((key) => key !== '');
  return [...new Set(keys)];
}

/** How a video fits a file, or null when it does not. */
export function matchKind(
  file: FileFacts,
  candidate: { readonly title: string; readonly sizeBytes: number | null; readonly durationMs: number | null },
): MatchKind | null {
  if (candidate.sizeBytes === file.sizeBytes) return 'size';
  if (file.durationMs === null || candidate.durationMs === null) return null;
  if (Math.abs(file.durationMs - candidate.durationMs) > DURATION_TOLERANCE_MS) return null;
  return fileTitleKeys(file.name).includes(titleKey(candidate.title)) ? 'studio' : 'length';
}

/** What the pages read so far found without settling it: the Studio matches, and whether any video was as long. */
type Carried<T> = { readonly studio: readonly T[]; readonly length: boolean };

export type PageVerdict<T> =
  | { readonly kind: 'found'; readonly video: T }
  | { readonly kind: 'refused'; readonly why: FindRefusal }
  | { readonly kind: 'go-on'; readonly carried: Carried<T> };

/**
 * Judge one page of videos with what earlier pages carried; `last` says no page follows. A video of the very size
 * settles it at once. Nothing else does until the list ends, since a later video may be the very size.
 */
export function judgePage<T>(
  page: readonly { readonly video: T; readonly match: MatchKind | null }[],
  carried: Carried<T>,
  last: boolean,
): PageVerdict<T> {
  const [exact, ...others] = page.filter((entry) => entry.match === 'size');
  if (exact) return others.length === 0 ? { kind: 'found', video: exact.video } : { kind: 'refused', why: 'many' };

  const studio = [...carried.studio, ...page.filter((entry) => entry.match === 'studio').map((entry) => entry.video)].slice(0, STUDIO_KEPT);
  const length = carried.length || page.some((entry) => entry.match === 'length');
  if (!last) return { kind: 'go-on', carried: { studio, length } };

  const [only, second] = studio;
  if (second !== undefined) return { kind: 'refused', why: 'many' };
  if (only !== undefined) return { kind: 'found', video: only };
  return { kind: 'refused', why: length ? 'length' : 'none' };
}

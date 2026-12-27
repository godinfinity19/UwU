import { youtubeVideoId } from '@/lib/templates/content-repost/link';

/**
 * ── What a paste, a drop or a keyboard puts in the field ────────────────────
 *
 * A link is taken as it arrives, with no press after it; text that is typed waits for Enter or its button. Kept apart
 * from the component so each rule is tested alone. Client-safe.
 */

/** The link a text is, when it is one video's link and nothing else; null otherwise. */
export function linkAlone(text: string): string | null {
  const link = text.trim();
  return youtubeVideoId(link) === null ? null : link;
}

const GIVEN: ReadonlySet<string> = new Set(['insertFromPaste', 'insertFromDrop']);

/**
 * Whether a change of the text was a text given at once, to be judged now, not one still being typed. A phone's
 * keyboard may put a copied link in as if it were typed: a link that came with more than its last letter is given too.
 *
 * @param inputType the browser's own word for the change (`InputEvent.inputType`)
 */
export function isGivenWhole(was: string, now: string, inputType: string): boolean {
  return GIVEN.has(inputType) || (now.length - was.length > 1 && linkAlone(now) !== null);
}

const TAKEN: ReadonlySet<string> = new Set(['Files', 'text/uri-list', 'text/plain']);

/** Whether a drag carries anything the field reads; a browser tells only the kinds until it is let go. */
export const mayTake = (kinds: readonly string[]): boolean => kinds.some((kind) => TAKEN.has(kind));

export type Dropped = { readonly kind: 'link'; readonly link: string } | { readonly kind: 'files'; readonly files: File[] };

/**
 * What was let go over the field: a video's link before the files, since a browser hands a picture over with the link
 * under it; the files before any other text; and that text when it is all there is, so the field can say it is no link.
 */
export function dropOf(data: { readonly getData: (kind: string) => string; readonly files: ArrayLike<File> }): Dropped | null {
  const addresses = data.getData('text/uri-list').split(/\r?\n/).filter((line) => !line.startsWith('#'));
  const texts = [...addresses, data.getData('text/plain')].map((text) => text.trim()).filter((text) => text !== '');
  const link = texts.find((text) => linkAlone(text) !== null);
  if (link) return { kind: 'link', link };
  const files = Array.from(data.files);
  if (files.length > 0) return { kind: 'files', files };
  return texts[0] ? { kind: 'link', link: texts[0] } : null;
}

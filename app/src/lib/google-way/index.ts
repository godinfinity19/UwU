/**
 * ── The automatic way: a video's file, handed over by Google (ADR-215) ───────
 *
 * The door of this folder. `walkExport` takes a person's export as far as it goes now, and `findFile` finds one video
 * in its archives. Everything here is behind the way's lock (`templates/content-repost/door-trials.ts`), which each
 * caller asks for itself.
 */

export { findFile, type NoFile } from './find-file';
export { walkExport, type Walked } from './walk';

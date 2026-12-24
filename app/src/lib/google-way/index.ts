/**
 * ── The automatic way: a video's file, handed over by Google (ADR-215) ───────
 *
 * The door of this folder. `walkExport` takes a person's export as far as it goes now, and `findFile` finds one video
 * in its archives; `openExportConsent`, `finishExportConsent` and `leaveExport` are the person's own consent, and
 * `readGoogleView` is what a page says of it all. Everything here is behind the way's lock (`templates/content-repost/door-trials.ts`), which each
 * caller asks for itself.
 */

export { finishExportConsent, isExportConsent, leaveExport, openExportConsent, type ConsentOutcome } from './consent';
export { findFile, type NoFile } from './find-file';
export { readListed, type ListedVideo } from './listed';
export { walkExport, type Walked } from './walk';
export { readGoogleView } from './waits';
export type { GoogleGrant, GoogleView, GoogleWait } from './view';

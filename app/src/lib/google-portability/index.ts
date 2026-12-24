/**
 * ── Google's Data Portability API, for one person's own public videos ────────
 *
 * The door of this folder: the consent and its tokens (`consent.ts`), the export and its state (`exports.ts`) and what
 * Google refuses (`errors.ts`). `stand-in.ts` answers as Google for tests: no real Google has answered any of it yet.
 */

export { exchangePortabilityCode, portabilityConsentUrl, renewPortabilityToken, revokePortabilityGrant } from './consent';
export { isExportLimit, type ExportAccess, type ExportLimit } from './errors';
export { readExportState, resetPortabilityAuthorization, retryExport, startExport, type ExportState } from './exports';

/**
 * ── Google's Data Portability API, for one person's own public videos ────────
 *
 * The door of this folder: the consent and its tokens (`consent.ts`). `stand-in.ts` answers as Google for tests. Not
 * here yet: nothing in the product calls any of it, no token is kept, and no real Google has answered it.
 */

export { exchangePortabilityCode, portabilityConsentUrl, renewPortabilityToken, revokePortabilityGrant } from './consent';

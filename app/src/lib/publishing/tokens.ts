/**
 * ── A sign-in's tokens (ADR-118, ADR-136) ────────────────────────────────────
 *
 * Google's access token lives an hour and TikTok's two; each is renewed from a refresh token the account keeps
 * sealed. TikTok hands back a new refresh token with every renewal and the old one stops working at once, so a
 * renewal says whether the refresh token changed. Vimeo's token has neither an end nor a refresh token: it lasts
 * while it is used.
 */

/** A sign-in renewed from a refresh token: an access token with its end, and the refresh token it is renewed from. */
export type RenewableTokens = {
  readonly accessToken: string;
  readonly accessExpiresAt: string;
  readonly refreshToken: string;
  /** TikTok's 180 days; null for Google's, which has no fixed end */
  readonly refreshExpiresAt: string | null;
};

/** A sign-in whose token lasts on its own while it is used (Vimeo's): no end, and no refresh token. */
export type LastingTokens = {
  readonly accessToken: string;
  readonly accessExpiresAt: null;
  readonly refreshToken: null;
  readonly refreshExpiresAt: null;
};

/** What a sign-in hands over. */
export type TokenSet = RenewableTokens | LastingTokens;

/** What a renewal hands over: a new access token, and a new refresh token when the platform rotates it, else null. */
export type TokenRenewal = {
  readonly accessToken: string;
  readonly accessExpiresAt: string;
  readonly refreshToken: string | null;
  readonly refreshExpiresAt: string | null;
};

/** An instant `seconds` after `nowMs`, as the database keeps it. */
export function after(nowMs: number, seconds: number): string {
  return new Date(nowMs + seconds * 1000).toISOString();
}

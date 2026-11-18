/**
 * ── A sign-in's tokens, for the platforms whose access token is short (ADR-118) ──
 *
 * Google's access token lives an hour and TikTok's two; each is renewed from a refresh token the account keeps
 * sealed. TikTok hands back a new refresh token with every renewal and the old one stops working at once, so a
 * renewal says whether the refresh token changed.
 */

/** What a sign-in hands over: an access token with its end, and the refresh token it is renewed from. */
export type TokenSet = {
  readonly accessToken: string;
  readonly accessExpiresAt: string;
  readonly refreshToken: string;
  /** TikTok's 180 days; null for Google's, which has no fixed end */
  readonly refreshExpiresAt: string | null;
};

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

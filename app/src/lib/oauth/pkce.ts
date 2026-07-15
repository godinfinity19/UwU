import crypto from 'node:crypto'

/**
 * PKCE + CSRF-state helpers for the OAuth flows (server-only). PKCE (RFC 7636)
 * is required by TikTok (S256); the `state` token guards every provider against
 * CSRF. Both are generated at start and verified/consumed at the callback.
 */

/** A URL-safe random token (base64url), default 32 bytes → 43 chars. */
export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url')
}

/**
 * PKCE verifier: 43–128 chars from the unreserved set. 32 random bytes as
 * base64url yields 43 chars — within spec.
 */
export function createCodeVerifier(): string {
  return randomToken(32)
}

/** PKCE S256 challenge = BASE64URL(SHA256(verifier)). */
export function codeChallengeS256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url')
}

/** Constant-time compare for the state token (avoids timing leaks). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return crypto.timingSafeEqual(ab, bb)
}

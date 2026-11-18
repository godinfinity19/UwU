import { z } from 'zod';

/**
 * ── The state a platform's sign-in carries there and back (ADR-108, ADR-118) ──
 *
 * Every connect flow opens the platform's dialog with a fresh state sealed in a cookie for its callback's path, and
 * the callback takes the code only with that state, from the same person in the same organisation. Google's also
 * carries a PKCE verifier (RFC 7636): the dialog is sent its S256 challenge, and the code is exchanged with the
 * verifier, so a code taken on its way back is of no use alone.
 */

/** How long a sign-in may take, from opening the dialog to coming back. */
export const CONNECT_COOKIE_TTL_MS = 10 * 60_000;

/** What a sign-in's cookie holds: the state, who started it and where, and the PKCE verifier when the flow uses one. */
export const connectStateSchema = z.object({
  state: z.string().min(32).max(128),
  orgId: z.string().min(1),
  userId: z.string().min(1),
  verifier: z.string().min(43).max(128).optional(),
});

export type ConnectState = z.infer<typeof connectStateSchema>;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A state no one can guess: 32 random bytes, base64url. */
export function newState(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** A PKCE verifier: 32 random bytes, base64url, 43 characters of the unreserved set RFC 7636 asks for. */
export function newVerifier(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** A verifier's S256 challenge: base64url of its SHA-256. */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** Whether the state that came back is the one sealed, compared in time that does not depend on where they differ. */
export function sameState(given: string, sealed: string): boolean {
  if (given.length !== sealed.length) return false;
  let difference = 0;
  for (let i = 0; i < given.length; i += 1) difference |= given.charCodeAt(i) ^ sealed.charCodeAt(i);
  return difference === 0;
}

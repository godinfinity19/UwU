import { cookies } from 'next/headers'
import type { OAuthProviderId } from './providers'

/**
 * OAuth transient session (server-only). The `state` (CSRF) and PKCE
 * `code_verifier` are set as short-lived HttpOnly cookies at start and
 * consumed at the callback. Scoped per platform so parallel connects don't
 * clash. Never readable by client JS.
 */

const STATE_TTL_SECONDS = 600 // 10 min to complete the OAuth round-trip

function stateCookie(platform: OAuthProviderId): string {
  return `oauth_state_${platform}`
}
function verifierCookie(platform: OAuthProviderId): string {
  return `oauth_verifier_${platform}`
}
/**
 * Did this round-trip begin in a popup?
 *
 * The callback has to decide where to land, and by then the only thing that
 * remembers how the journey started is the server. It cannot ride on the
 * redirect_uri (that must match the platform's registration character for
 * character) and it cannot ride on `state` (which is a CSRF comparison, not a
 * carrier). So it rides beside them, in the same short-lived cookie set, and is
 * consumed by the same `clearOAuthSession` — nothing to leak and nothing to
 * expire on its own.
 */
function modeCookie(platform: OAuthProviderId): string {
  return `oauth_popup_${platform}`
}

export function setOAuthSession(
  platform: OAuthProviderId,
  state: string,
  codeVerifier?: string,
  inPopup = false,
): void {
  const jar = cookies()
  const opts = {
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: STATE_TTL_SECONDS,
  }
  jar.set(stateCookie(platform), state, opts)
  if (codeVerifier) jar.set(verifierCookie(platform), codeVerifier, opts)
  if (inPopup) jar.set(modeCookie(platform), '1', opts)
}

/** True when the flow was started from a popup window. */
export function startedInPopup(platform: OAuthProviderId): boolean {
  return cookies().get(modeCookie(platform))?.value === '1'
}

export function readOAuthSession(platform: OAuthProviderId): { state: string | null; codeVerifier: string | null } {
  const jar = cookies()
  return {
    state: jar.get(stateCookie(platform))?.value ?? null,
    codeVerifier: jar.get(verifierCookie(platform))?.value ?? null,
  }
}

export function clearOAuthSession(platform: OAuthProviderId): void {
  const jar = cookies()
  jar.delete(stateCookie(platform))
  jar.delete(verifierCookie(platform))
  jar.delete(modeCookie(platform))
}

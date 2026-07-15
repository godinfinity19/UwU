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

export function setOAuthSession(platform: OAuthProviderId, state: string, codeVerifier?: string): void {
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
}

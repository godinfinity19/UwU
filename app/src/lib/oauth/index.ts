/**
 * Unified OAuth barrel (Constitution §2 — public API). The routes and UI import
 * from here, never from a specific provider file.
 */
export { OAUTH_PROVIDERS, getOAuthProvider, type OAuthProviderId } from './providers'
export { getAppCredentials, storeOAuthToken } from './store'
export { setOAuthSession, readOAuthSession, clearOAuthSession } from './session'
export { createCodeVerifier, codeChallengeS256, randomToken, safeEqual } from './pkce'
export type { OAuthProvider, OAuthTokenResult, OAuthPlatform } from './types'

/** Build the exact redirect URI for a platform from the request origin. */
export function buildRedirectUri(origin: string, platform: string): string {
  return `${origin}/auth/${platform}/callback`
}

/**
 * Unified OAuth barrel (Constitution §2 — public API). The routes and UI import
 * from here, never from a specific provider file.
 */
export { OAUTH_PROVIDERS, getOAuthProvider, type OAuthProviderId } from './providers'
export { getAppCredentials, storeOAuthToken } from './store'
export { setOAuthSession, readOAuthSession, clearOAuthSession, startedInPopup } from './session'
export { createCodeVerifier, codeChallengeS256, randomToken, safeEqual } from './pkce'
export type { OAuthProvider, OAuthTokenResult, OAuthPlatform } from './types'

/** Build the exact redirect URI for a platform from the request origin. */
export function buildRedirectUri(origin: string, platform: string): string {
  return `${origin}/auth/${platform}/callback`
}

/**
 * The public origin the *user's browser* used — NOT the container's internal
 * address. Behind a reverse proxy (Traefik) `new URL(request.url).origin` is the
 * internal `http://0.0.0.0:3000`, which breaks OAuth redirect_uri matching. Trust
 * `APP_URL` first (set in the container env), then the proxy's forwarded headers,
 * and only fall back to the request origin for local dev.
 */
export function getPublicOrigin(request: Request): string {
  const appUrl = process.env.APP_URL?.trim()
  if (appUrl) return appUrl.replace(/\/+$/, '')

  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (host) {
    const proto = request.headers.get('x-forwarded-proto') ?? 'https'
    return `${proto}://${host}`
  }
  return new URL(request.url).origin
}

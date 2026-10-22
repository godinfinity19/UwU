/**
 * Unified OAuth barrel (Constitution §2 — public API). The routes and UI import
 * from here, never from a specific provider file.
 */
export { OAUTH_PROVIDERS, getOAuthProvider, type OAuthProviderId } from './providers'
export { getAppCredentials, storeOAuthToken } from './store'
export { setOAuthSession, readOAuthSession, clearOAuthSession, startedInPopup } from './session'
export { createCodeVerifier, codeChallengeS256, randomToken, safeEqual } from './pkce'
export { originMatchesRequest } from './origin'
export type { OAuthProvider, OAuthTokenResult, OAuthPlatform } from './types'

import { appUrl, dashboardUrl } from '@/lib/urls'
import { resolveOAuthOrigin } from './origin'

/** Build the exact redirect URI for a platform from the request origin. */
export function buildRedirectUri(origin: string, platform: string): string {
  return `${origin}/auth/${platform}/callback`
}

/**
 * The origin every OAuth round-trip is pinned to — start, `redirect_uri`, token
 * exchange and callback all derive from this one call, so they can never
 * disagree with each other. The dashboard host comes first: that is where the
 * connections page is and where the platform consoles have the callback
 * registered (`docs/OAUTH_REFERENCE`). See `./origin.ts` for the rule and the
 * history (ISSUES `BUG-3`).
 */
export function getPublicOrigin(request: Request): string {
  return resolveOAuthOrigin(request, { dashboardUrl: dashboardUrl(), appUrl: appUrl() })
}

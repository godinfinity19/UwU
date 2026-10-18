import { getSecretWithMeta } from '@/lib/secrets'
import { UserFacingError } from '@/lib/errors'
import { getOAuthProvider } from './providers'
import { storeOAuthToken, getAppCredentials } from './store'

/**
 * Hand out a platform access token that is actually alive.
 *
 * WHY this module exists: tokens were read straight from the vault and shipped to
 * n8n, so 24 hours after a TikTok sign-in every publish died with
 * `access_token_invalid` — while the dashboard still said "متصل". The refresh
 * token (365d, stored in the vault row's meta since day one) had zero consumers.
 * This is that consumer.
 *
 * Refresh runs lazily at use-time, not on a timer: the only moment a token MUST
 * be fresh is when something is about to call the platform, and a cron would
 * just burn the rotating refresh token on idle days.
 */

/** Refresh when the token is within this window of expiry — covers clock skew and
 *  the upload's own duration (a token must outlive the request it authorizes). */
const EXPIRY_MARGIN_MS = 10 * 60 * 1000

const RECONNECT_AR = (label: string): string =>
  `${label} connection expired — please sign in again from the "Connections & Accounts" page.`

/**
 * Returns a live access token for the platform, refreshing and re-persisting it
 * when it is expired or about to expire. Returns null when the platform was never
 * connected. Throws a user-facing message when the token is dead and cannot be
 * refreshed (no refresh token / provider without refresh / refresh rejected) —
 * a truthful error at click-time beats a cryptic gateway error later.
 */
export async function ensureFreshPlatformToken(
  orgId: string,
  platformId: string,
  labelAr: string,
): Promise<string | null> {
  const provider = getOAuthProvider(platformId)
  if (!provider) return null

  const stored = await getSecretWithMeta(orgId, provider.tokenKey)
  if (!stored) return null

  const expiresAt = typeof stored.meta.expiresAt === 'number' ? stored.meta.expiresAt : null
  // No recorded expiry = long-lived (Meta's 60d token) — trust it as-is.
  if (expiresAt === null || Date.now() < expiresAt - EXPIRY_MARGIN_MS) return stored.value

  const refreshToken = typeof stored.meta.refreshToken === 'string' ? stored.meta.refreshToken : null
  if (!refreshToken || !provider.refreshToken) throw new UserFacingError(RECONNECT_AR(labelAr))

  const creds = await getAppCredentials(orgId, provider)
  if (!creds) throw new UserFacingError(RECONNECT_AR(labelAr))

  try {
    const fresh = await provider.refreshToken({
      refreshToken,
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
    })
    // Preserve identity when the refresh response omits it (Google's does).
    if (!fresh.identity && typeof stored.meta.identity === 'string') {
      fresh.identity = stored.meta.identity
    }
    await storeOAuthToken(orgId, provider, fresh)
    return fresh.accessToken
  } catch (e) {
    // A spent/revoked refresh token is not recoverable in code — the owner must
    // sign in again. Log the detail, surface the truth (§6).
    console.error(`[oauth] ${platformId} token refresh failed:`, e instanceof Error ? e.message : e)
    throw new UserFacingError(RECONNECT_AR(labelAr))
  }
}

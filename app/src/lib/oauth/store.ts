import { getSecret, setSecret } from '@/lib/secrets'
import type { OAuthProvider, OAuthTokenResult } from './types'

/**
 * Persist an OAuth token result into the encrypted vault (server-only). The
 * access token goes under the provider's `tokenKey`; refresh token, expiry and
 * identity ride in the row's non-secret `meta` jsonb so status/refresh logic can
 * read them without a second secret. (Constitution §8 — encrypted at rest.)
 */
export async function storeOAuthToken(
  orgId: string,
  provider: OAuthProvider,
  token: OAuthTokenResult,
): Promise<void> {
  /**
   * A choice is still owed (see `OAuthTokenResult.selection`). Park the token
   * under its own key and provision NOTHING.
   *
   * Writing `provider.tokenKey` here would be the whole bug back in a new shape:
   * `getPlatformStatuses` reads that key to decide "connected", so the platform
   * would report itself ready while holding a user token that cannot publish
   * anywhere. And overwriting it would destroy a working connection the moment
   * somebody opened the sign-in screen and walked away.
   */
  if (token.selection) {
    await setSecret(orgId, token.selection.pendingKey, token.accessToken, {
      ...token.meta,
      expiresAt: token.expiresAt,
      startedAt: new Date().toISOString(),
    })
    return
  }

  await setSecret(orgId, provider.tokenKey, token.accessToken, {
    ...token.meta,
    refreshToken: token.refreshToken,
    expiresAt: token.expiresAt,
    identity: token.identity,
    connectedAt: new Date().toISOString(),
  })
  // Some exchanges yield more than one secret (Meta derives the Page token + page
  // id and the linked Instagram business id/token), so one sign-in provisions every
  // key the publish path needs. `setSecret` rejects empty values, so the exchange
  // pushes only non-empty ones.
  for (const derived of token.derivedSecrets ?? []) {
    await setSecret(orgId, derived.key, derived.value, {
      ...(derived.meta ?? {}),
      connectedAt: new Date().toISOString(),
    })
  }
}

/** Read the owner-entered App credentials (client id/secret) for a provider. */
export async function getAppCredentials(
  orgId: string,
  provider: OAuthProvider,
): Promise<{ clientId: string; clientSecret: string } | null> {
  const [clientId, clientSecret] = await Promise.all([
    getSecret(orgId, provider.appKeys.clientId),
    getSecret(orgId, provider.appKeys.clientSecret),
  ])
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

import { optionalEnv } from '@/lib/env'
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

/**
 * ── App credentials: OURS first, the org's only as an override ──────────────
 *
 * ## 🔴 The design error this corrects
 *
 * A Client ID and Client Secret identify **this product** to the platform. They
 * are not the customer's property, they are not per-customer, and there is
 * nothing a customer can do to obtain them except go and register a developer
 * application of their own — which is a different product from the one they
 * bought. Storing them per-org meant pressing «الربط التلقائي» opened a form
 * asking for a Meta App Secret. That is not an automatic connection; that is
 * asking somebody to become a developer before they can log in.
 *
 * Every SaaS that offers "sign in with X" configures those two values ONCE, on
 * the server, and every customer just clicks. So: the environment is the normal
 * source, and the vault is an **override** for the agency that genuinely wants
 * its own app registration (its own rate limits, its own review status, its own
 * brand on the consent screen).
 *
 * The order is deliberate — vault first, env second — because an org that has
 * gone to the trouble of registering its own app must not have ours silently
 * substituted underneath it.
 *
 * ⚠️ Both halves are required from the SAME source. Mixing our client id with
 * an org's secret produces a token exchange that fails with a message about the
 * redirect URI, which is the least helpful error in this entire subsystem.
 */
export async function getAppCredentials(
  orgId: string,
  provider: OAuthProvider,
): Promise<{ clientId: string; clientSecret: string } | null> {
  const [vaultId, vaultSecret] = await Promise.all([
    getSecret(orgId, provider.appKeys.clientId),
    getSecret(orgId, provider.appKeys.clientSecret),
  ])
  if (vaultId && vaultSecret) return { clientId: vaultId, clientSecret: vaultSecret }

  const fallback = platformAppCredentialsFromEnv(provider.id)
  return fallback
}

/**
 * The product's own registration with a platform, from the server environment.
 *
 * Read through `optionalEnv()` rather than a validated accessor on purpose:
 * these are OPTIONAL. A deployment that has not registered a Snapchat
 * app yet is a normal deployment, not a misconfigured one, and failing startup
 * over a missing key that only one screen needs would be the wrong trade.
 * `hasPlatformAppEnv` lets the UI answer "can this button work" without ever
 * reading the values.
 */
/**
 * Canonical name first, historical alias second.
 *
 * `.env.example` has shipped `FACEBOOK_APP_ID` and `YOUTUBE_CLIENT_ID` since
 * Phase 3 while the vault keys were named `meta_app_id` and
 * `youtube_oauth_client_id`. Picking one and ignoring the other would have
 * silently disabled sign-in on the live server — the values are there, under the
 * older spelling. Both are read, canonical wins, and `.env.example` documents
 * the canonical one so new deployments converge.
 */
const ENV_KEYS: Record<string, { id: string[]; secret: string[] }> = {
  tiktok: { id: ['TIKTOK_CLIENT_KEY'], secret: ['TIKTOK_CLIENT_SECRET'] },
  youtube: {
    id: ['YOUTUBE_OAUTH_CLIENT_ID', 'YOUTUBE_CLIENT_ID'],
    secret: ['YOUTUBE_OAUTH_CLIENT_SECRET', 'YOUTUBE_CLIENT_SECRET'],
  },
  facebook: { id: ['META_APP_ID', 'FACEBOOK_APP_ID'], secret: ['META_APP_SECRET', 'FACEBOOK_APP_SECRET'] },
  /* Instagram authenticates through the SAME Meta app (ADR-030 Path A). */
  instagram: { id: ['META_APP_ID', 'FACEBOOK_APP_ID'], secret: ['META_APP_SECRET', 'FACEBOOK_APP_SECRET'] },
  snapchat: { id: ['SNAPCHAT_CLIENT_ID'], secret: ['SNAPCHAT_CLIENT_SECRET'] },
}

function firstEnv(names: string[]): string | null {
  for (const name of names) {
    const value = optionalEnv(name)
    if (value) return value
  }
  return null
}

export function platformAppCredentialsFromEnv(
  platform: string,
): { clientId: string; clientSecret: string } | null {
  const names = ENV_KEYS[platform]
  if (!names) return null
  const clientId = firstEnv(names.id)
  const clientSecret = firstEnv(names.secret)
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

/** Is a platform's sign-in available from OUR configuration alone? */
export function hasPlatformAppEnv(platform: string): boolean {
  return platformAppCredentialsFromEnv(platform) !== null
}

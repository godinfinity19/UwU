import type { SecretKey } from '@/lib/secrets'
import type { PlatformId } from '@/lib/platforms/types'

/**
 * Unified OAuth contracts (Constitution §2/§4). Every "sign in with <platform>"
 * flow implements one `OAuthProvider` strategy; the start route and the generic
 * callback route depend only on this interface, never on a specific platform.
 * Adding a platform = adding a strategy + registering it (Open/Closed).
 */

/** Platforms that support dashboard OAuth (subset of PlatformId). */
export type OAuthPlatform = Extract<
  PlatformId,
  'tiktok' | 'youtube' | 'facebook' | 'instagram' | 'snapchat'
>

/** Which vault keys hold this platform's App credentials (entered once by the owner). */
export type AppCredentialKeys = {
  /** Client ID / Client Key of the platform App. */
  clientId: SecretKey
  /** Client Secret of the platform App. */
  clientSecret: SecretKey
}

/** The normalized result of a token exchange, ready to persist in the vault. */
export type OAuthTokenResult = {
  /** The access token used to call the platform API. */
  accessToken: string
  /** Refresh token (TikTok/Google) — null for Meta (no refresh token). */
  refreshToken: string | null
  /** Unix ms when the access token expires (null = unknown / long-lived). */
  expiresAt: number | null
  /** Platform identity handle (TikTok open_id, Meta page/ig id) — stored in meta. */
  identity: string | null
  /** Extra non-secret metadata to keep alongside the token (e.g. scope, page id). */
  meta: Record<string, unknown>
  /**
   * Extra vault secrets derived during the SAME exchange (Meta: the Page token +
   * page id + linked Instagram business id/token). `storeOAuthToken` persists each
   * under its own key, so ONE sign-in provisions every key the publish path needs.
   * Omitted for single-token platforms (TikTok/YouTube/Snapchat).
   */
  derivedSecrets?: Array<{ key: SecretKey; value: string; meta?: Record<string, unknown> }>
  /**
   * Set when the exchange produced a token that is **not yet the answer**: the
   * person administers more than one publishable destination and has to choose.
   *
   * Meta is the case that forced this. `/me/accounts` returns every Page somebody
   * administers in an order Meta does not promise, so taking the first one binds
   * publishing to an arbitrary Page and never says so. A count in the metadata was
   * a confession, not a fix.
   *
   * When present, `storeOAuthToken` parks the token under `pendingKey` and
   * provisions NOTHING, and the callback sends the person to `route` instead of
   * reporting a connection. The existing connection — if any — is left untouched
   * until they commit, so an abandoned picker degrades to "nothing changed".
   *
   * YouTube will want this too (a Google account can own several channels).
   */
  selection?: {
    /** Dashboard path to send the person to, e.g. `/connections/meta/select`. */
    route: string
    /** Vault key the pre-selection token is parked under. */
    pendingKey: SecretKey
  }
}

/** Everything the start route needs to build the authorize redirect. */
export type AuthorizeInput = {
  clientId: string
  redirectUri: string
  /** Random CSRF token (also set as an HttpOnly cookie). */
  state: string
  /** PKCE code challenge (S256) when the provider requires PKCE, else undefined. */
  codeChallenge?: string
}

/** Everything the callback route needs to exchange the code for tokens. */
export type ExchangeInput = {
  code: string
  clientId: string
  clientSecret: string
  redirectUri: string
  /** PKCE verifier when the provider requires PKCE, else undefined. */
  codeVerifier?: string
}

/** Everything a provider needs to trade a refresh token for a new access token. */
export type RefreshInput = {
  refreshToken: string
  clientId: string
  clientSecret: string
}

/** One platform's OAuth strategy (Ports & Adapters — §A2). */
export type OAuthProvider = {
  id: OAuthPlatform
  /** Human label for buttons ("تسجيل الدخول بتيك توك"). */
  labelAr: string
  /** Vault keys holding the owner-entered App credentials. */
  appKeys: AppCredentialKeys
  /** Vault key the resulting access token is stored under. */
  tokenKey: SecretKey
  /** Whether this provider needs PKCE (TikTok = true). */
  usesPkce: boolean
  /** Build the full authorize URL to redirect the user to. */
  buildAuthorizeUrl: (input: AuthorizeInput) => string
  /** Exchange the callback `code` for tokens (server-side, holds the secret). */
  exchangeCode: (input: ExchangeInput) => Promise<OAuthTokenResult>
  /**
   * Trade the stored refresh token for a fresh access token. Absent on platforms
   * that issue no refresh token (Meta) — for those, an expired token can only be
   * fixed by signing in again.
   */
  refreshToken?: (input: RefreshInput) => Promise<OAuthTokenResult>
}

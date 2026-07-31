import { SECRET_KEYS, listSecretKeys, type SecretKey } from '@/lib/secrets'
import { PLATFORM_ORDER, PLATFORM_REGISTRY } from './registry'
import type { DisconnectReason, PlatformId, PlatformStatus } from './types'

/**
 * Live connection status, computed from vault key *names* only — values are
 * never decrypted here (Constitution §8: least privilege).
 *
 * OAuth platforms (tiktok/youtube/facebook/instagram) are "connected" once their
 * access-token key is present in the vault — the dashboard OAuth flow stores it
 * there on callback. Non-OAuth platforms (threads) keep the field-based logic.
 */

const NOTE_COMPLETE_FIELDS_AR = 'أكمل الحقول الناقصة'
const NOTE_OAUTH_SIGN_IN_AR = 'سجّل الدخول من الداشبورد ليكتمل الاتصال'
const NOTE_OAUTH_EXPIRED_AR = 'انتهت صلاحية الربط — سجّل الدخول من جديد'

/**
 * Access-token vault key per OAuth platform. Hardcoded (mirrors
 * OAUTH_PROVIDERS[id].tokenKey) so status.ts stays free of the providers module,
 * which pulls server-only network code. Typed against SecretKey so a typo can't
 * compile. Threads is intentionally absent — it uses the manual field logic.
 */
const OAUTH_TOKEN_KEY: Partial<Record<PlatformId, SecretKey>> = {
  tiktok: SECRET_KEYS.tiktokAccessToken,
  youtube: SECRET_KEYS.youtubeOauthAccessToken,
  facebook: SECRET_KEYS.facebookPageToken,
  instagram: SECRET_KEYS.instagramAccessToken,
  snapchat: SECRET_KEYS.snapchatAccessToken,
}

/** Compute the status of every registered platform for one org (one vault read). */
export async function getPlatformStatuses(orgId: string): Promise<PlatformStatus[]> {
  const rows = await listSecretKeys(orgId)
  const present = new Set(rows.map((row) => row.key))
  const metaByKey = new Map(rows.map((row) => [row.key, row.meta]))
  return PLATFORM_ORDER.map((id) => computeStatus(id, present, metaByKey))
}

function computeStatus(
  id: PlatformId,
  present: Set<string>,
  metaByKey: Map<string, Record<string, unknown>>,
): PlatformStatus {
  const meta = PLATFORM_REGISTRY[id]
  const setKeys = meta.fields.map((f) => f.vaultKey).filter((key) => present.has(key))

  const tokenKey = OAUTH_TOKEN_KEY[id]
  if (tokenKey) return computeOAuthStatus(id, tokenKey, present, setKeys, metaByKey.get(tokenKey))

  const missingKeys = meta.fields
    .filter((f) => f.required)
    .map((f) => f.vaultKey)
    .filter((key) => !present.has(key))
  const state =
    missingKeys.length === 0 ? 'connected' : setKeys.length > 0 ? 'partial' : 'disconnected'
  return {
    id,
    state,
    setKeys,
    missingKeys,
    noteAr: state === 'partial' ? NOTE_COMPLETE_FIELDS_AR : null,
    reason: state === 'connected' ? null : 'incomplete-fields',
    /* Field-based platforms record nothing about when or for whom a key was
       entered, so these are honestly null rather than guessed from a row date. */
    connectedAt: null,
    expiresAt: null,
    accountName: null,
  }
}

/**
 * OAuth platform status. A token key alone is NOT proof of a connection: an
 * expired token that has no refresh token (or whose platform can't refresh —
 * Meta) is dead weight, and showing "متصل" over it hid a day of failed TikTok
 * publishes. Expired-but-refreshable still counts as connected because the
 * publish path refreshes lazily (see oauth/refresh.ts). `setKeys` still reports
 * which manual/App keys exist; `missingKeys` names the token when absent.
 */
function computeOAuthStatus(
  id: PlatformId,
  tokenKey: SecretKey,
  present: Set<string>,
  setKeys: string[],
  tokenMeta: Record<string, unknown> | undefined,
): PlatformStatus {
  const expiresAt = typeof tokenMeta?.expiresAt === 'number' ? tokenMeta.expiresAt : null
  const hasRefresh = typeof tokenMeta?.refreshToken === 'string' && tokenMeta.refreshToken.length > 0
  const expiredBeyondRepair = expiresAt !== null && Date.now() >= expiresAt && !hasRefresh
  const hasToken = present.has(tokenKey)
  const connected = hasToken && !expiredBeyondRepair
  const reason: DisconnectReason = connected ? null : expiredBeyondRepair ? 'expired' : 'no-token'

  /* Identity, when the exchange reported one. Meta names the Page, the others
     return an opaque id — either is better than a card that says "connected" and
     names nothing, and null is better than inventing a handle. */
  const accountName =
    typeof tokenMeta?.pageName === 'string' && tokenMeta.pageName.length > 0
      ? tokenMeta.pageName
      : typeof tokenMeta?.identity === 'string' && tokenMeta.identity.length > 0
        ? tokenMeta.identity
        : null
  const connectedAt = typeof tokenMeta?.connectedAt === 'string' ? tokenMeta.connectedAt : null
  // Surface the App creds too — they aren't platform "fields" but the owner sets
  // them to enable sign-in, so listing them as set-keys keeps the drawer honest.
  const appKeys =
    id === 'facebook' || id === 'instagram'
      ? [SECRET_KEYS.metaAppId, SECRET_KEYS.metaAppSecret]
      : id === 'youtube'
        ? [SECRET_KEYS.youtubeOauthClientId, SECRET_KEYS.youtubeOauthClientSecret]
        : id === 'snapchat'
          ? [SECRET_KEYS.snapchatClientId, SECRET_KEYS.snapchatClientSecret]
          : [SECRET_KEYS.tiktokClientKey, SECRET_KEYS.tiktokClientSecret]
  const allSet = Array.from(new Set([...setKeys, ...appKeys.filter((k) => present.has(k))]))

  return {
    id,
    state: connected ? 'connected' : 'disconnected',
    setKeys: allSet,
    missingKeys: connected ? [] : [tokenKey],
    noteAr: connected ? null : expiredBeyondRepair ? NOTE_OAUTH_EXPIRED_AR : NOTE_OAUTH_SIGN_IN_AR,
    reason,
    connectedAt,
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    accountName,
  }
}

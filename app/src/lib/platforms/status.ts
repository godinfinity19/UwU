import { SECRET_KEYS, listSecretKeys, type SecretKey } from '@/lib/secrets'
import { PLATFORM_ORDER, PLATFORM_REGISTRY } from './registry'
import type { PlatformId, PlatformStatus } from './types'

/**
 * Live connection status, computed from vault key *names* only — values are
 * never decrypted here (Constitution §8: least privilege).
 *
 * OAuth platforms (tiktok/youtube/facebook/instagram) are "connected" once their
 * access-token key is present in the vault — the dashboard OAuth flow stores it
 * there on callback. Non-OAuth platforms (threads) keep the field-based logic.
 */

const NOTE_COMPLETE_FIELDS_AR = 'أكمل الحقول الناقصة'
const NOTE_OAUTH_SIGN_IN_AR = 'سجّل الدخول من الداشبورد عشان يكتمل الاتصال'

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
}

/** Compute the status of every registered platform for one org (one vault read). */
export async function getPlatformStatuses(orgId: string): Promise<PlatformStatus[]> {
  const rows = await listSecretKeys(orgId)
  const present = new Set(rows.map((row) => row.key))
  return PLATFORM_ORDER.map((id) => computeStatus(id, present))
}

function computeStatus(id: PlatformId, present: Set<string>): PlatformStatus {
  const meta = PLATFORM_REGISTRY[id]
  const setKeys = meta.fields.map((f) => f.vaultKey).filter((key) => present.has(key))

  const tokenKey = OAUTH_TOKEN_KEY[id]
  if (tokenKey) return computeOAuthStatus(id, tokenKey, present, setKeys)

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
  }
}

/**
 * OAuth platform status: connected the moment its access token is in the vault.
 * `setKeys` still reports which manual/App keys exist so the UI can show what
 * the owner has entered; `missingKeys` names the token when it isn't there yet.
 */
function computeOAuthStatus(
  id: PlatformId,
  tokenKey: SecretKey,
  present: Set<string>,
  setKeys: string[],
): PlatformStatus {
  const connected = present.has(tokenKey)
  // Surface the App creds too — they aren't platform "fields" but the owner sets
  // them to enable sign-in, so listing them as set-keys keeps the drawer honest.
  const appKeys =
    id === 'facebook' || id === 'instagram'
      ? [SECRET_KEYS.metaAppId, SECRET_KEYS.metaAppSecret]
      : id === 'youtube'
        ? [SECRET_KEYS.youtubeOauthClientId, SECRET_KEYS.youtubeOauthClientSecret]
        : [SECRET_KEYS.tiktokClientKey, SECRET_KEYS.tiktokClientSecret]
  const allSet = Array.from(new Set([...setKeys, ...appKeys.filter((k) => present.has(k))]))

  return {
    id,
    state: connected ? 'connected' : 'disconnected',
    setKeys: allSet,
    missingKeys: connected ? [] : [tokenKey],
    noteAr: connected ? null : NOTE_OAUTH_SIGN_IN_AR,
  }
}

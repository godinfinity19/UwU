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
/** Facebook is linked, but the Page has no professional Instagram account on it. */
const NOTE_IG_NO_BUSINESS_AR =
  'فيسبوك مربوط، لكن الصفحة ليس عليها حساب إنستجرام احترافي — اربط الحساب بالصفحة ثم سجّل الدخول بفيسبوك مرة أخرى'
/** Instagram has no sign-in of its own — it comes with Facebook. */
const NOTE_IG_NEEDS_FACEBOOK_AR = 'إنستجرام يُفعَّل مع فيسبوك — اربط فيسبوك أولًا'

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
  /* Instagram's credential IS the Facebook Page token (ADR-030 Path A) — see the
     note on PLATFORM_TOKEN_KEY in `lib/n8n/n8n-pipeline.ts`. Reading the same key
     is what makes "Instagram is connected" mean the same thing here, in the
     publish path and on the overview. */
  instagram: SECRET_KEYS.facebookPageToken,
  snapchat: SECRET_KEYS.snapchatAccessToken,
}

/**
 * A platform whose connection is DERIVED from another one's.
 *
 * Instagram has no sign-in of its own: the same Meta app, the same scopes, the
 * same exchange, and the same token. A second "sign in with Instagram" button is
 * a second door to one room — and it is the door the owner pressed, concluding
 * the product was broken when the real gap was a missing Meta App Secret.
 *
 * The UI reads this to render Instagram as derived state instead of an action.
 */
export const DERIVES_FROM: Partial<Record<PlatformId, PlatformId>> = {
  instagram: 'facebook',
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
  if (tokenKey) {
    const base = computeOAuthStatus(id, tokenKey, present, setKeys, metaByKey.get(tokenKey))

    /**
     * Instagram needs one thing Facebook does not: the linked IG business id.
     *
     * Sharing the Page token is what makes the credential impossible to drift —
     * but a Page with no linked professional Instagram account has a perfectly
     * valid token and nowhere to publish. Reporting that as "connected" would
     * hand the publish path a target it cannot resolve, which is the same class
     * of lie the shared token just removed. So the id is a second requirement,
     * with its own sentence.
     */
    if (id === 'instagram' && base.state === 'connected' && !present.has(SECRET_KEYS.instagramBusinessId)) {
      return {
        ...base,
        state: 'partial',
        missingKeys: [SECRET_KEYS.instagramBusinessId],
        reason: 'incomplete-fields',
        noteAr: NOTE_IG_NO_BUSINESS_AR,
      }
    }
    return base
  }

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

  /**
   * The account NAME — and only a name.
   *
   * This used to fall through to `tokenMeta.identity`, which is the platform's
   * opaque handle: TikTok's `open_id`, a Meta page id. So the TikTok card
   * rendered a forty-character random string as its account label, in a place
   * where every neighbouring card shows a page name. It is not a credential
   * (open_id is an app-scoped identifier and cannot authenticate anything) but
   * it is indistinguishable from one at a glance, and a UI that displays
   * key-shaped strings unprompted teaches the reader that this product leaks
   * keys. It also named nothing a human could recognise.
   *
   * A card that says «متصل» and stops is more honest than one that says a
   * random string. Getting a real handle back means ASKING the platform for it
   * at connect time — TikTok's /v2/user/info/ returns `display_name` and
   * `avatar_url` under the `user.info.basic` scope we already hold. ISSUES.md
   * carries that as the follow-up; it is a fetch, not a fallback.
   */
  const accountName =
    typeof tokenMeta?.pageName === 'string' && tokenMeta.pageName.length > 0
      ? tokenMeta.pageName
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
    /* A derived platform must not tell the reader to "sign in from the
       dashboard" — it has no sign-in. It names the platform it comes with. */
    noteAr: connected
      ? null
      : expiredBeyondRepair
        ? NOTE_OAUTH_EXPIRED_AR
        : DERIVES_FROM[id]
          ? NOTE_IG_NEEDS_FACEBOOK_AR
          : NOTE_OAUTH_SIGN_IN_AR,
    reason,
    connectedAt,
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    accountName,
  }
}

import { SECRET_KEYS, listSecretKeys, type SecretKey } from '@/lib/secrets'
import { hasPlatformAppEnv } from '@/lib/oauth/store'
import { APP_KEYS, CAPABILITY_KEYS, OAUTH_TOKEN_KEY } from './keys'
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

const NOTE_COMPLETE_FIELDS_AR = 'Complete the missing fields'
const NOTE_OAUTH_SIGN_IN_AR = 'Sign in from the dashboard to complete the connection'
const NOTE_OAUTH_EXPIRED_AR = 'Connection expired — please sign in again'
/** Facebook is linked, but the Page has no professional Instagram account on it. */
const NOTE_IG_NO_BUSINESS_AR =
  'Facebook is connected, but the Page has no professional Instagram account — link the account to your Page, then sign in with Facebook again'
/** Instagram has no sign-in of its own — it comes with Facebook. */
const NOTE_IG_NEEDS_FACEBOOK_AR = 'Instagram is enabled via Facebook — connect Facebook first'
/** Publishing works; reading does not. Say which, not "not connected". */
const NOTE_PUBLISH_ONLY_AR =
  'Publishing works — analytics require an API key and Channel ID under "Manual Setup"'

/* `OAUTH_TOKEN_KEY` used to be declared here. It now lives in `./keys` beside
   the two lists a disconnect needs, because "what makes this connected" and
   "what a disconnect removes" being written in two files is exactly how they
   came to disagree — see the header of that module. */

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
  return PLATFORM_ORDER.map((id) => withCapabilities(computeStatus(id, present, metaByKey), present))
}

/**
 * Ask the vault the two questions separately, and let the answers disagree.
 *
 * A platform that can publish but cannot be measured is a real, common and
 * perfectly workable state — it is YouTube's default one, because Google issues
 * publishing through a sign-in and reading through a hand-entered API key. The
 * product used to call that "connected" and then render an insights panel that
 * immediately said «اربط يوتيوب أولًا», so the same drawer carried a green
 * banner and a red one about the same platform at the same moment.
 *
 * `state` is downgraded to `partial` when exactly one capability is available,
 * and the note names the missing half instead of the whole connection.
 */
function withCapabilities(base: PlatformStatus, present: Set<string>): PlatformStatus {
  const needs = CAPABILITY_KEYS[base.id]
  const has = (keys: string[]) => keys.length > 0 && keys.every((key) => present.has(key))

  /* Sign-in works if the ORG registered its own app, or — the normal case — if
     this deployment carries ours. Answered here because the browser can see
     neither the vault nor the server env. */
  const appKeys = APP_KEYS[base.id] ?? []
  const appReady =
    (appKeys.length > 0 && appKeys.every((key) => present.has(key))) || hasPlatformAppEnv(base.id)

  const canPublish = has(needs.publish) && base.reason !== 'expired'
  const canReadInsights = has(needs.insights) && base.reason !== 'expired'
  const missingForInsights = needs.insights.filter((key) => !present.has(key))

  /* A platform with no insights adapter is not "missing" anything — there is
     nothing to ask it for. Only a platform that HAS one and lacks its keys is
     half-connected. */
  const hasInsightsAdapter = needs.insights.length > 0
  const halfConnected = base.state === 'connected' && hasInsightsAdapter && !canReadInsights

  if (!halfConnected) return { ...base, canPublish, canReadInsights, missingForInsights, appReady }

  return {
    ...base,
    state: 'partial',
    reason: 'incomplete-fields',
    missingKeys: missingForInsights,
    noteAr: NOTE_PUBLISH_ONLY_AR,
    canPublish,
    canReadInsights,
    missingForInsights,
    appReady,
  }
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
    /* Filled by `withCapabilities` — the one place that asks the vault per
       capability, so no branch here can answer it differently. */
    canPublish: false,
    canReadInsights: false,
    missingForInsights: [],
    appReady: false,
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
  /* Surface the App creds too — they aren't platform "fields" but the owner sets
     them to enable sign-in, so listing them as set-keys keeps the drawer honest.
     The four-branch ternary that used to be here was a third copy of the same
     table; `APP_KEYS` is the one. */
  const appKeys = APP_KEYS[id] ?? []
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
    canPublish: false,
    canReadInsights: false,
    missingForInsights: [],
    appReady: false,
  }
}

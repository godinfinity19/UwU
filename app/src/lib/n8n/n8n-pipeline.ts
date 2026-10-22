import { getN8nConnection } from '@/lib/data/connections'
import { getSecret, SECRET_KEYS, type SecretKey } from '@/lib/secrets'
import { ensureFreshPlatformToken } from '@/lib/oauth/refresh'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { UserFacingError } from '@/lib/errors'
import { PUBLISH_PLATFORMS } from '@/lib/publishing/targets'
import type { Platform } from '@/types/db'
import type { PipelineTrigger, PublishRequest, TriggerResult } from './types'

/** Arabic platform names for publish messages — derived from the publish registry
 *  (§2 one source of truth; no second hand-maintained label list). */
const PLATFORM_LABELS_AR = Object.fromEntries(
  PUBLISH_PLATFORMS.map((p) => [p.id, p.labelAr]),
) as Record<Platform, string>

/**
 * Which vault-stored access token each platform's n8n branch needs handed to it.
 * All three publish via the media-worker with the dashboard's per-org OAuth token
 * (auto-refreshed) — YouTube included, now that it no longer uses n8n's own shared
 * Google credential. n8n can't decrypt the vault, so we resolve + refresh here.
 */
const PLATFORM_TOKEN_KEY: Partial<Record<Platform, SecretKey>> = {
  tiktok: SECRET_KEYS.tiktokAccessToken,
  youtube: SECRET_KEYS.youtubeOauthAccessToken,
  facebook: SECRET_KEYS.facebookPageToken,
  snapchat: SECRET_KEYS.snapchatAccessToken,
  /**
   * ⚠️ Instagram reads the **Facebook Page token**, not a token of its own.
   *
   * Instagram publishing is Path A (ADR-030): the credential IS the Page token —
   * `metaExchange` literally did `derivedSecrets.push({ instagramAccessToken,
   * value: page.access_token })`, i.e. it wrote the same string under a second
   * key. That copy is not a convenience, it is a **drift surface**, and it drifted
   * in production: the live vault held `instagram_business_id` with **no**
   * `instagram_access_token`, because the Facebook sign-in that provisioned it
   * predated the derivation. Instagram read as disconnected while Facebook was
   * publishing fine, and no amount of UI could have made that state honest.
   *
   * Pointing at the Page token deletes the class of bug: Instagram works in the
   * same instant Facebook works, and a half-provisioned state cannot exist.
   * `instagram_business_id` stays — that IS Instagram-specific identity.
   */
  instagram: SECRET_KEYS.facebookPageToken,
}

/**
 * Some platforms publish to a specific account/page id the worker needs (Instagram's
 * business id, Facebook's page id). n8n can't decrypt the vault, so the dashboard
 * resolves it and passes it as `accountId`. Add a platform's key here to enable it.
 */
const ACCOUNT_ID_KEY: Partial<Record<Platform, SecretKey>> = {
  instagram: SECRET_KEYS.instagramBusinessId,
  facebook: SECRET_KEYS.facebookPageId,
}

/**
 * n8n adapter for the {@link PipelineTrigger} port (Constitution §A2 — SDKs/
 * external systems sit behind an interface). It POSTs to the owner's n8n webhooks
 * with the shared `x-rf-secret` header so the endpoints stay authenticated.
 * SERVER-ONLY (reads the vault via the service-role client).
 */
const WEBHOOK_HEADER = 'x-rf-secret'
const TIMEOUT_MS = 15000

class N8nPipelineTrigger implements PipelineTrigger {
  constructor(
    private readonly baseUrl: string,
    private readonly secret: string,
    /** Resolves a platform's decrypted access token (null when none is stored). */
    private readonly getPlatformToken: (platform: Platform) => Promise<string | null>,
    /** Resolves a platform's target account/page id (null when it needs none). */
    private readonly getAccountId: (platform: Platform) => Promise<string | null>,
  ) {}

  private async post(path: string, body: unknown, successMessage: string): Promise<TriggerResult> {
    try {
      const res = await resilientFetch(`${this.baseUrl}/webhook/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [WEBHOOK_HEADER]: this.secret },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (res.ok) return { ok: true, message: successMessage }
      if (res.status === 403 || res.status === 401)
        return { ok: false, message: 'Request rejected (webhook secret mismatch) — please reconnect.' }
      if (res.status === 404)
        return { ok: false, message: 'Workflow not found or inactive on n8n.' }
      return { ok: false, message: `n8n responded with status ${res.status}.` }
    } catch (e) {
      // Friendly to the user, detailed in the logs (§6). Never log the secret.
      console.error(`[n8n] webhook '${path}' failed:`, e instanceof Error ? e.message : e)
      return { ok: false, message: 'Could not reach n8n — check your connection in Connections & Accounts.' }
    }
  }

  startClipJob(url: string, force = false): Promise<TriggerResult> {
    return this.post(
      'clip-job',
      { url, force },
      'Job started ✅ — clipping takes about 15 minutes, and drafts will appear in the Studio as soon as they are ready.',
    )
  }

  processLatest(): Promise<TriggerResult> {
    return this.post('latest', {}, 'Job started ✅ — fetching and clipping the latest video; drafts will appear shortly.')
  }

  async publishClip({ clipId, platform, storageUrl, title, hashtags, tiktokPostInfo }: PublishRequest): Promise<TriggerResult> {
    // One unified webhook; the workflow Switches on `platform`. `storageUrl` is
    // the presigned clip the worker downloads, and `platformToken` hands n8n the
    // decrypted (and freshly-refreshed) token it can't decrypt from the vault.
    const label = PLATFORM_LABELS_AR[platform]
    let platformToken: string | null
    try {
      platformToken = await this.getPlatformToken(platform)
    } catch (e) {
      // A dead, unrefreshable token surfaces as an ordinary failed result so the
      // caller's revert path runs and the clip never sticks on 'scheduled'.
      if (e instanceof UserFacingError) return { ok: false, message: e.message }
      throw e
    }
    // IG/FB publish additionally need a target account/page id (n8n can't decrypt
    // the vault, so the dashboard resolves it and hands it over as accountId).
    const accountId = await this.getAccountId(platform)
    return this.post(
      'publish',
      {
        clipId,
        platform,
        storageUrl,
        platformToken,
        title: title ?? null,
        hashtags: hashtags ?? [],
        accountId,
        // Validated by the action against a fresh creator_info (PRD-1); the
        // workflow hands it to the worker's TikTok init call untouched.
        tiktokPostInfo: platform === 'tiktok' ? (tiktokPostInfo ?? null) : null,
      },
      `Uploading to ${label} ✅ — status will update to "Published" momentarily.`,
    )
  }
}

/**
 * Build a trigger for an org: base URL from its n8n connection, the webhook
 * secret from the encrypted vault. Throws a typed message when either is missing.
 */
export async function createPipelineTrigger(orgId: string): Promise<PipelineTrigger> {
  const conn = await getN8nConnection(orgId)
  if (!conn?.base_url) {
    throw new UserFacingError('Connect n8n first from the "Connections & Accounts" page.')
  }
  const secret = await getSecret(orgId, SECRET_KEYS.pipelineWebhookSecret)
  if (!secret) {
    throw new UserFacingError('Pipeline webhook secret is missing — reconnect or contact support.')
  }
  // n8n can't decrypt the vault, so we resolve a platform's token here (lazily,
  // only for the platform being published to) and pass it in the webhook payload.
  // ensureFresh refreshes an expired token first (TikTok's die in 24h) — before
  // this, day-old connections failed with access_token_invalid mid-publish. It
  // falls back to a plain vault read for keys that aren't OAuth-managed (e.g. a
  // Facebook page token entered by hand).
  const getPlatformToken = async (platform: Platform): Promise<string | null> => {
    const key = PLATFORM_TOKEN_KEY[platform]
    if (!key) return null
    const fresh = await ensureFreshPlatformToken(orgId, platform, PLATFORM_LABELS_AR[platform])
    return fresh ?? getSecret(orgId, key)
  }
  const getAccountId = (platform: Platform): Promise<string | null> => {
    const key = ACCOUNT_ID_KEY[platform]
    return key ? getSecret(orgId, key) : Promise.resolve(null)
  }
  return new N8nPipelineTrigger(conn.base_url.replace(/\/+$/, ''), secret, getPlatformToken, getAccountId)
}

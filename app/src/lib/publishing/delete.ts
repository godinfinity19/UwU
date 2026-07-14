import { getSecret, SECRET_KEYS } from '@/lib/secrets'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import type { Platform } from '@/types/db'

/**
 * Per-platform post deletion (Constitution §4 — open/closed). Registering a new
 * platform is one entry in this map, not an edit to a conditional. Server-only:
 * uses tokens from the encrypted vault.
 */
type Deleter = (externalId: string, orgId: string) => Promise<void>

const DELETERS: Partial<Record<Platform, Deleter>> = {
  facebook: async (externalId, orgId) => {
    const token = await getSecret(orgId, SECRET_KEYS.facebookPageToken)
    if (!token) return
    await resilientFetch(
      `https://graph.facebook.com/v25.0/${externalId}?access_token=${encodeURIComponent(token)}`,
      { method: 'DELETE', signal: AbortSignal.timeout(10000) },
    )
  },
  // youtube / instagram / tiktok / threads: their tokens live in n8n's credential
  // vault, so their deletion is routed through n8n alongside their publish flow.
}

/** Best-effort remove a published post from its platform. Never throws. */
export async function deleteFromPlatform(
  orgId: string,
  platform: Platform,
  externalId: string,
): Promise<void> {
  try {
    await DELETERS[platform]?.(externalId, orgId)
  } catch (e) {
    console.error(`[publishing] delete ${platform}/${externalId} failed:`, e instanceof Error ? e.message : e)
  }
}

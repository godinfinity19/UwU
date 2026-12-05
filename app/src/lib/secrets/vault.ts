import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { encryptSecret, decryptSecret } from '@/lib/crypto/encryption'

/**
 * Secrets vault — the single, encrypted, org-bound source of truth for API keys,
 * OAuth client secrets and platform tokens (Constitution §8, §A1, §A2).
 *
 * SERVER-ONLY. Every value is AES-256-GCM encrypted before it touches Postgres,
 * and the `org_secrets` table is service-role only (see migration 0005). This
 * module is the *only* sanctioned door to those secrets.
 *
 * Bootstrap secrets needed to reach the vault itself (Supabase service key, the
 * encryption master key) stay in env by design — read them via `@/lib/env`.
 */

/** Known secret keys. Add new ones here so callers can't typo a key at runtime. */
export const SECRET_KEYS = {
  /**
   * The clip era's Gemini key. The editor never reads it, nor `editor_gemini_key`, which held a customer's own key
   * between ADR-137 and ADR-150: the writer's key is the platform's now, a Worker secret (`lib/editor/names.ts`), and a
   * row left under either name must not become a live key by a feature being added.
   */
  geminiApiKey: 'gemini_api_key',
  youtubeDataApiKey: 'youtube_data_api_key',
  youtubeOauthClientId: 'youtube_oauth_client_id',
  youtubeOauthClientSecret: 'youtube_oauth_client_secret',
  youtubeOauthAccessToken: 'youtube_oauth_access_token',
  youtubeChannelId: 'youtube_channel_id',
  pipelineWebhookSecret: 'pipeline_webhook_secret',
  facebookPageId: 'facebook_page_id',
  facebookPageToken: 'facebook_page_token',
  metaAppId: 'meta_app_id',
  metaAppSecret: 'meta_app_secret',
  /**
   * The long-lived USER token, parked between the Meta sign-in and the moment the
   * person picks which Page to publish as.
   *
   * It is a real secret with a real reach — it can enumerate and act on every Page
   * the person administers — so it lives here rather than in a cookie, and the
   * selection step DELETES it. If you find one older than a few minutes, somebody
   * abandoned the picker: it is safe to remove.
   */
  metaPendingUserToken: 'meta_pending_user_token',
  instagramBusinessId: 'instagram_business_id',
  instagramAccessToken: 'instagram_access_token',
  threadsUserId: 'threads_user_id',
  threadsAccessToken: 'threads_access_token',
  tiktokClientKey: 'tiktok_client_key',
  tiktokClientSecret: 'tiktok_client_secret',
  tiktokAccessToken: 'tiktok_access_token',
  snapchatClientId: 'snapchat_client_id',
  snapchatClientSecret: 'snapchat_client_secret',
  snapchatAccessToken: 'snapchat_access_token',
} as const

export type SecretKey = (typeof SECRET_KEYS)[keyof typeof SECRET_KEYS]

export type SecretMeta = Record<string, unknown>

/** Fetch + decrypt a secret. Returns null when it isn't set. */
export async function getSecret(orgId: string, key: SecretKey): Promise<string | null> {
  const supabase = createSupabaseAdminClient()
  const { data, error } = await supabase
    .from('org_secrets')
    .select('value_ciphertext')
    .eq('org_id', orgId)
    .eq('key', key)
    .maybeSingle()

  if (error) throw new Error(`vault.getSecret(${key}) failed: ${error.message}`)
  if (!data) return null
  return decryptSecret(data.value_ciphertext)
}

/**
 * Fetch + decrypt a secret together with its `meta` jsonb — one query, for
 * callers that must judge the value by its metadata (e.g. token expiry) before
 * using it. Returns null when the secret isn't set.
 */
export async function getSecretWithMeta(
  orgId: string,
  key: SecretKey,
): Promise<{ value: string; meta: SecretMeta } | null> {
  const supabase = createSupabaseAdminClient()
  const { data, error } = await supabase
    .from('org_secrets')
    .select('value_ciphertext, meta')
    .eq('org_id', orgId)
    .eq('key', key)
    .maybeSingle()
  if (error) throw new Error(`vault.getSecretWithMeta(${key}) failed: ${error.message}`)
  if (!data) return null
  return { value: decryptSecret(data.value_ciphertext), meta: (data.meta ?? {}) as SecretMeta }
}

/** Encrypt + upsert a secret (bound to the org). `meta` holds NON-secret data. */
export async function setSecret(
  orgId: string,
  key: SecretKey,
  value: string,
  meta: SecretMeta = {},
): Promise<void> {
  if (!value) throw new Error(`vault.setSecret(${key}): empty value refused.`)
  const supabase = createSupabaseAdminClient()
  const { error } = await supabase.from('org_secrets').upsert(
    {
      org_id: orgId,
      key,
      value_ciphertext: encryptSecret(value),
      meta,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'org_id,key' },
  )
  if (error) throw new Error(`vault.setSecret(${key}) failed: ${error.message}`)
}

/** True when the secret exists — without decrypting or returning the value. */
export async function hasSecret(orgId: string, key: SecretKey): Promise<boolean> {
  const supabase = createSupabaseAdminClient()
  const { data, error } = await supabase
    .from('org_secrets')
    .select('key')
    .eq('org_id', orgId)
    .eq('key', key)
    .maybeSingle()
  if (error) throw new Error(`vault.hasSecret(${key}) failed: ${error.message}`)
  return Boolean(data)
}

/** List which secrets are set for an org (keys + meta only — never values). */
export async function listSecretKeys(
  orgId: string,
): Promise<Array<{ key: string; meta: SecretMeta; updated_at: string }>> {
  const supabase = createSupabaseAdminClient()
  const { data, error } = await supabase
    .from('org_secrets')
    .select('key, meta, updated_at')
    .eq('org_id', orgId)
    .order('key')
  if (error) throw new Error(`vault.listSecretKeys failed: ${error.message}`)
  return (data ?? []).map((r) => ({ key: r.key, meta: r.meta as SecretMeta, updated_at: r.updated_at }))
}

/**
 * Which orgs hold this secret at all — ids only, never values.
 *
 * Exists for the Meta data-deletion callback, which arrives signed by an app
 * secret and has to work out WHICH tenant that signature belongs to before it can
 * verify anything. That is a genuine chicken-and-egg: the secret identifies the
 * org, and the org holds the secret. Listing the candidates and testing the
 * signature against each is the honest resolution.
 */
export async function findOrgsWithSecret(key: SecretKey): Promise<string[]> {
  const supabase = createSupabaseAdminClient()
  const { data, error } = await supabase.from('org_secrets').select('org_id').eq('key', key)
  if (error) throw new Error(`vault.findOrgsWithSecret(${key}) failed: ${error.message}`)
  return [...new Set((data ?? []).map((r) => r.org_id as string))]
}

/** Remove a secret (e.g. on disconnect / rotation to empty). */
export async function deleteSecret(orgId: string, key: SecretKey): Promise<void> {
  const supabase = createSupabaseAdminClient()
  const { error } = await supabase
    .from('org_secrets')
    .delete()
    .eq('org_id', orgId)
    .eq('key', key)
  if (error) throw new Error(`vault.deleteSecret(${key}) failed: ${error.message}`)
}

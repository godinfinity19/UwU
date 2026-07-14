import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { decryptSecret } from '@/lib/crypto/encryption'
import type { N8nConnection } from '@/types/db'

/** The single door to the `n8n_connections` table (Constitution §1/§2). */
export type N8nConnectionSummary = Pick<N8nConnection, 'base_url' | 'status'>

export async function getN8nConnection(orgId: string): Promise<N8nConnectionSummary | null> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('n8n_connections')
    .select('base_url, status')
    .eq('org_id', orgId)
    .maybeSingle()
  if (error) throw new Error(`getN8nConnection failed: ${error.message}`)
  return data ?? null
}

/** Base URL + decrypted API key for read-only calls to the n8n public API. */
export type N8nCredentials = { baseUrl: string; apiKey: string }

/**
 * Fetch the org's n8n base URL + decrypted API key together — the pair needed to
 * call the authenticated public API (`X-N8N-API-KEY`). SERVER-ONLY (service-role
 * read + decrypt). Returns null when n8n isn't configured yet.
 */
export async function getN8nCredentials(orgId: string): Promise<N8nCredentials | null> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('n8n_connections')
    .select('base_url, api_key_ciphertext')
    .eq('org_id', orgId)
    .maybeSingle()
  if (error) throw new Error(`getN8nCredentials failed: ${error.message}`)
  if (!data?.base_url || !data.api_key_ciphertext) return null
  return { baseUrl: data.base_url.replace(/\/+$/, ''), apiKey: decryptSecret(data.api_key_ciphertext) }
}

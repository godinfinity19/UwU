'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption'
import { resilientFetch } from '@/lib/net/resilient-fetch'

export type ConnState = { ok: boolean; message: string } | null

const schema = z.object({
  base_url: z.string().url().max(300),
  api_key: z.string().min(1).max(4000),
})

/** Validate reachability + the API key against the n8n public API. */
async function pingN8n(baseUrl: string, apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await resilientFetch(`${baseUrl}/api/v1/workflows?limit=1`, {
      headers: { 'X-N8N-API-KEY': apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) return { ok: true, message: 'n8n متصل والمفتاح صحيح ✅' }
    if (res.status === 401) return { ok: false, message: 'مفتاح API غير صحيح — راجعه من إعدادات n8n.' }
    return { ok: false, message: `n8n ردّ بحالة ${res.status}.` }
  } catch {
    return { ok: false, message: 'تعذّر الوصول لـ n8n — راجع الرابط وتأكّد من أن الخادم يعمل.' }
  }
}

/** Save the n8n URL + API key (encrypted), auto-generate the webhook secret, then test. */
export async function saveAndTestN8n(_prev: ConnState, formData: FormData): Promise<ConnState> {
  const supabase = createSupabaseServerClient()
  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch {
    return { ok: false, message: 'سجّل الدخول من جديد.' }
  }

  const base_url = String(formData.get('base_url') ?? '')
    .trim()
    .replace(/\/+$/, '')
  const typedKey = String(formData.get('api_key') ?? '').trim()

  /* `.eq('org_id', orgId)` is not belt-and-braces here — it is the fix for a
     latent bug. This read leaned entirely on RLS, which returned exactly one row
     while `auth_org_id()` could only ever name one org. Migration 0013 widened
     visibility to every org you are a member of, and `maybeSingle()` THROWS on
     more than one row — so the moment a second agency existed, saving an n8n
     connection would have started failing with a PostgREST error. */
  const { data: existing } = await supabase
    .from('n8n_connections')
    .select('*')
    .eq('org_id', orgId)
    .maybeSingle()

  // Keep the saved key when the field is left blank (masked "•••• محفوظ").
  const apiKey =
    typedKey !== ''
      ? typedKey
      : existing?.api_key_ciphertext
        ? decryptSecret(existing.api_key_ciphertext)
        : ''

  const parsed = schema.safeParse({ base_url, api_key: apiKey })
  if (!parsed.success) {
    return { ok: false, message: 'يلزم رابط n8n صحيح (https://) + مفتاح API.' }
  }

  const result = await pingN8n(parsed.data.base_url, parsed.data.api_key)

  const row: Record<string, unknown> = {
    org_id: orgId,
    base_url: parsed.data.base_url,
    api_key_ciphertext: encryptSecret(parsed.data.api_key),
    // Auto-generate the webhook shared secret once (client never types it).
    secret_ciphertext:
      existing?.secret_ciphertext ?? encryptSecret(crypto.randomBytes(24).toString('base64url')),
    status: result.ok ? 'connected' : 'error',
    last_tested_at: new Date().toISOString(),
    last_error: result.ok ? null : result.message,
  }

  const { error } = await supabase.from('n8n_connections').upsert(row, { onConflict: 'org_id' })
  if (error) return { ok: false, message: `فشل الحفظ: ${error.message}` }

  revalidatePath('/connections')
  return result
}

/** Re-test the stored connection. */
export async function testN8n(_prev: ConnState, _formData: FormData): Promise<ConnState> {
  const supabase = createSupabaseServerClient()
  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch {
    return { ok: false, message: 'سجّل الدخول من جديد.' }
  }

  // scoped for the same reason as the read in `saveAndTestN8n` above
  const { data: conn } = await supabase
    .from('n8n_connections')
    .select('*')
    .eq('org_id', orgId)
    .maybeSingle()
  if (!conn?.base_url || !conn.api_key_ciphertext) {
    return { ok: false, message: 'احفظ الرابط والمفتاح أولًا.' }
  }

  const result = await pingN8n(conn.base_url, decryptSecret(conn.api_key_ciphertext))
  await supabase
    .from('n8n_connections')
    .update({
      status: result.ok ? 'connected' : 'error',
      last_tested_at: new Date().toISOString(),
      last_error: result.ok ? null : result.message,
    })
    .eq('org_id', orgId)

  revalidatePath('/connections')
  return result
}

/** Placeholder — auto-installing workflows lands with the media-worker phase. */
export async function installN8nWorkflows(_prev: ConnState, _formData: FormData): Promise<ConnState> {
  return {
    ok: false,
    message: 'التركيب التلقائي لمسارات العمل يُفعَّل في المرحلة القادمة (media-worker) — قريبًا.',
  }
}

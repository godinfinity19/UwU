'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { encryptSecret } from '@/lib/crypto/encryption'
import { resilientFetch } from '@/lib/net/resilient-fetch'

export type N8nState = { ok: boolean; message: string } | null

const schema = z.object({
  base_url: z.string().url().max(300),
  secret: z.string().max(500),
})

/** Save the org's n8n base URL + (encrypted) shared secret. */
export async function saveN8nConnection(_prev: N8nState, formData: FormData): Promise<N8nState> {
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
  const secret = String(formData.get('secret') ?? '')

  const parsed = schema.safeParse({ base_url, secret })
  if (!parsed.success) {
    return { ok: false, message: 'رابط n8n غير صحيح (لازم يبدأ بـ https://).' }
  }

  const row: Record<string, unknown> = {
    org_id: orgId,
    base_url: parsed.data.base_url,
    status: 'disconnected',
  }
  // Only overwrite the secret when a new one is typed (blank = keep existing).
  if (secret.trim() !== '') {
    row.secret_ciphertext = encryptSecret(secret.trim())
  }

  const { error } = await supabase.from('n8n_connections').upsert(row, { onConflict: 'org_id' })
  if (error) {
    return { ok: false, message: `فشل الحفظ: ${error.message}` }
  }

  revalidatePath('/settings')
  return { ok: true, message: 'تم حفظ إعدادات n8n ✅ — دوس "اختبار الاتصال".' }
}

/** Ping the org's n8n `/healthz` from the server and record the result. */
export async function testN8nConnection(_prev: N8nState, _formData: FormData): Promise<N8nState> {
  const supabase = createSupabaseServerClient()
  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch {
    return { ok: false, message: 'سجّل الدخول من جديد.' }
  }

  const { data: conn } = await supabase.from('n8n_connections').select('*').maybeSingle()
  if (!conn?.base_url) {
    return { ok: false, message: 'احفظ رابط n8n الأول.' }
  }

  let ok = false
  let message = ''
  try {
    const res = await resilientFetch(`${conn.base_url}/healthz`, {
      signal: AbortSignal.timeout(8000),
    })
    ok = res.ok
    message = ok ? 'n8n متصل وشغّال ✅' : `n8n ردّ بحالة ${res.status}.`
  } catch {
    ok = false
    message = 'تعذّر الوصول لـ n8n — راجع الرابط وإن السيرفر شغّال.'
  }

  await supabase
    .from('n8n_connections')
    .update({
      status: ok ? 'connected' : 'error',
      last_tested_at: new Date().toISOString(),
      last_error: ok ? null : message,
    })
    .eq('org_id', orgId)

  revalidatePath('/settings')
  return { ok, message }
}

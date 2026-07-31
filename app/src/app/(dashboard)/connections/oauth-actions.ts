'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getOrgId } from '@/lib/data/org'
import { getOAuthProvider } from '@/lib/oauth'
import { setSecret, type SecretKey } from '@/lib/secrets'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import type { ActionState } from './platform-actions'

/**
 * Server action for the owner's one-time OAuth App credentials (Client ID +
 * Client Secret of each platform App). Mirrors `savePlatformKeys`: values go
 * straight into the encrypted vault, are never echoed back, and a blank field
 * keeps whatever is already stored. This is what makes the "sign in with
 * <platform>" button work — the owner enters it once per platform. (§8/§A1)
 */

const CONNECTIONS_PATH = '/connections'
const SECRET_MAX_CHARS = 4000

// Only the four dashboard-OAuth platforms have App credentials to store here.
const oauthPlatformSchema = z.enum(['tiktok', 'youtube', 'facebook', 'instagram', 'snapchat'])
const secretValueSchema = z.string().min(1).max(SECRET_MAX_CHARS)

async function resolveOrgId(): Promise<string | null> {
  try {
    return await getOrgId(createSupabaseServerClient())
  } catch {
    return null
  }
}

/** Save the submitted Client ID / Client Secret of one OAuth platform's App. */
export async function saveOAuthAppCredentials(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const orgId = await resolveOrgId()
  if (!orgId) return { ok: false, message: 'سجّل الدخول من جديد.' }

  const platform = oauthPlatformSchema.safeParse(formData.get('platform'))
  if (!platform.success) return { ok: false, message: 'منصة غير معروفة.' }

  // Resolve the exact vault keys from the provider registry — never trust the
  // form to name a vault key; the provider owns which SecretKeys it uses.
  const provider = getOAuthProvider(platform.data)
  if (!provider) return { ok: false, message: 'منصة غير معروفة.' }

  const targets: Array<{ vaultKey: SecretKey; labelAr: string }> = [
    { vaultKey: provider.appKeys.clientId, labelAr: 'Client ID' },
    { vaultKey: provider.appKeys.clientSecret, labelAr: 'Client Secret' },
  ]

  let savedCount = 0
  try {
    for (const target of targets) {
      const raw = formData.get(target.vaultKey)
      const value = typeof raw === 'string' ? raw.trim() : ''
      if (value === '') continue // blank = keep whatever is already stored
      const parsed = secretValueSchema.safeParse(value)
      if (!parsed.success) {
        return { ok: false, message: `قيمة «${target.labelAr}» أطول من المسموح.` }
      }
      await setSecret(orgId, target.vaultKey, parsed.data)
      savedCount += 1
    }
  } catch (e) {
    // Vault errors carry key names only (no values) — safe to log, not to show.
    console.error('[oauth-actions] save failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'حدث خطأ أثناء الحفظ — حاول مرة أخرى.' }
  }

  if (savedCount === 0) {
    return { ok: false, message: 'اكتب قيمة واحدة على الأقل — الحقول الفارغة تحتفظ بالمحفوظ.' }
  }

  revalidatePath(CONNECTIONS_PATH)
  return { ok: true, message: 'تم حفظ بيانات المطوّر في الخزنة ✅ اضغط الآن زر تسجيل الدخول.' }
}

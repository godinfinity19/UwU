'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getOrgId } from '@/lib/data/org'
import { PLATFORM_ORDER, PLATFORM_REGISTRY, type PlatformId } from '@/lib/platforms'
import { SECRET_KEYS, deleteSecret, setSecret, type SecretKey } from '@/lib/secrets'
import { createSupabaseServerClient } from '@/lib/supabase/server'

/**
 * Server actions for the platform connection cards. Values go straight into the
 * encrypted vault — they are never echoed back, logged, or stored elsewhere.
 */

export type ActionState = { ok: boolean; message: string } | null

const CONNECTIONS_PATH = '/connections'
const SECRET_MAX_CHARS = 4000

const platformSchema = z.enum(PLATFORM_ORDER as [PlatformId, ...PlatformId[]])
const secretValueSchema = z.string().min(1).max(SECRET_MAX_CHARS)

// The registry is typed data, but the vault only accepts known SECRET_KEYS —
// re-check membership at this boundary instead of blind-casting (§5).
const KNOWN_SECRET_KEYS = new Set<string>(Object.values(SECRET_KEYS))

function asSecretKey(vaultKey: string): SecretKey {
  if (!KNOWN_SECRET_KEYS.has(vaultKey)) {
    throw new Error(`platform-actions: "${vaultKey}" is not a registered secret key`)
  }
  return vaultKey as SecretKey
}

async function resolveOrgId(): Promise<string | null> {
  try {
    return await getOrgId(createSupabaseServerClient())
  } catch {
    return null
  }
}

/** Save the submitted credential fields of one platform into the vault. */
export async function savePlatformKeys(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const orgId = await resolveOrgId()
  if (!orgId) return { ok: false, message: 'سجّل الدخول من جديد.' }

  const platform = platformSchema.safeParse(formData.get('platform'))
  if (!platform.success) return { ok: false, message: 'منصة غير معروفة.' }

  const fields = PLATFORM_REGISTRY[platform.data].fields
  let savedCount = 0
  try {
    for (const field of fields) {
      const raw = formData.get(field.vaultKey)
      const value = typeof raw === 'string' ? raw.trim() : ''
      if (value === '') continue // blank = keep whatever is already stored
      const parsed = secretValueSchema.safeParse(value)
      if (!parsed.success) {
        return { ok: false, message: `قيمة «${field.labelAr}» أطول من المسموح (${SECRET_MAX_CHARS} حرف).` }
      }
      await setSecret(orgId, asSecretKey(field.vaultKey), parsed.data)
      savedCount += 1
    }
  } catch (e) {
    // Vault errors carry key names only (no values) — safe to log, not to show.
    console.error('[platform-actions] save failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'حدث خطأ أثناء الحفظ — حاول مرة أخرى.' }
  }

  if (savedCount === 0) {
    return { ok: false, message: 'اكتب قيمة واحدة على الأقل — الحقول الفارغة تحتفظ بالمحفوظ.' }
  }

  revalidatePath(CONNECTIONS_PATH)
  return { ok: true, message: 'تم الحفظ في الخزنة المشفّرة ✅' }
}

/** Remove every stored credential of one platform from the vault. */
export async function disconnectPlatform(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const orgId = await resolveOrgId()
  if (!orgId) return { ok: false, message: 'سجّل الدخول من جديد.' }

  const platform = platformSchema.safeParse(formData.get('platform'))
  if (!platform.success) return { ok: false, message: 'منصة غير معروفة.' }

  try {
    for (const field of PLATFORM_REGISTRY[platform.data].fields) {
      await deleteSecret(orgId, asSecretKey(field.vaultKey))
    }
  } catch (e) {
    console.error('[platform-actions] disconnect failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'حدث خطأ أثناء الفصل — حاول مرة أخرى.' }
  }

  revalidatePath(CONNECTIONS_PATH)
  return { ok: true, message: 'تم فصل المنصة ومسح مفاتيحها' }
}

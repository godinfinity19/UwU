'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getOrgId } from '@/lib/data/org'
import { PLATFORM_ORDER, PLATFORM_REGISTRY, type PlatformId } from '@/lib/platforms'
import { APP_KEYS, CONNECTION_KEYS } from '@/lib/platforms/keys'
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
  if (!orgId) return { ok: false, message: 'Please sign in again.' }

  const platform = platformSchema.safeParse(formData.get('platform'))
  if (!platform.success) return { ok: false, message: 'Unknown platform.' }

  const fields = PLATFORM_REGISTRY[platform.data].fields
  let savedCount = 0
  try {
    for (const field of fields) {
      const raw = formData.get(field.vaultKey)
      const value = typeof raw === 'string' ? raw.trim() : ''
      if (value === '') continue // blank = keep whatever is already stored
      const parsed = secretValueSchema.safeParse(value)
      if (!parsed.success) {
        return { ok: false, message: `Value for "${field.labelAr}" exceeds the maximum length (${SECRET_MAX_CHARS} characters).` }
      }
      await setSecret(orgId, asSecretKey(field.vaultKey), parsed.data)
      savedCount += 1
    }
  } catch (e) {
    // Vault errors carry key names only (no values) — safe to log, not to show.
    console.error('[platform-actions] save failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'An error occurred while saving — please try again.' }
  }

  if (savedCount === 0) {
    return { ok: false, message: 'Enter at least one value — blank fields keep existing saved credentials.' }
  }

  revalidatePath(CONNECTIONS_PATH)
  return { ok: true, message: 'Saved to encrypted vault ✅' }
}

/**
 * End the link to an account: delete every key that IS the connection.
 *
 * ## 🔴 What this used to do, and why TikTok would not disconnect
 *
 * It iterated `PLATFORM_REGISTRY[platform].fields`, which for an OAuth platform
 * is the **App credentials** — the developer's Client Key and Secret. It never
 * touched `tiktok_access_token`, and that token is the one key
 * `getPlatformStatuses` reads to decide "connected". So pressing "Disconnect"
 * on TikTok deleted the app registration, left the token untouched, and the card
 * went on saying "Connected" — while sign-in became impossible, because sign-in needs
 * the very credentials that had just been deleted. One wrong list produced all
 * three symptoms the owner reported.
 *
 * Two corrections, both structural rather than a patch:
 *
 *  1. The list comes from `CONNECTION_KEYS`, which `status.ts` also reads
 *     through `OAUTH_TOKEN_KEY` — so "what makes this connected" and "what a
 *     disconnect removes" are now the same table and cannot drift apart again.
 *  2. **App credentials survive.** Disconnecting an account is not "forget my
 *     developer account", and reconnecting must not require pasting a Client
 *     Secret out of a platform console again.
 *
 * Manual platforms lose their registry fields as before, because for them the
 * fields ARE the connection — minus anything listed as an App key.
 */
export async function disconnectPlatform(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const orgId = await resolveOrgId()
  if (!orgId) return { ok: false, message: 'Please sign in again.' }

  const platform = platformSchema.safeParse(formData.get('platform'))
  if (!platform.success) return { ok: false, message: 'Unknown platform.' }
  const id = platform.data

  const appKeys = new Set<string>(APP_KEYS[id] ?? [])
  const doomed = new Set<string>(CONNECTION_KEYS[id])
  for (const field of PLATFORM_REGISTRY[id].fields) {
    if (!appKeys.has(field.vaultKey)) doomed.add(field.vaultKey)
  }

  try {
    for (const key of doomed) {
      await deleteSecret(orgId, asSecretKey(key))
    }
  } catch (e) {
    console.error('[platform-actions] disconnect failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'An error occurred while disconnecting — please try again.' }
  }

  revalidatePath(CONNECTIONS_PATH)
  return {
    ok: true,
    message: 'Account disconnected and tokens purged. App credentials are preserved — reconnecting takes one click.',
  }
}

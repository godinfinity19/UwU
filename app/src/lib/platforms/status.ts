import { SECRET_KEYS, listSecretKeys } from '@/lib/secrets'
import { PLATFORM_ORDER, PLATFORM_REGISTRY } from './registry'
import type { PlatformId, PlatformStatus } from './types'

/**
 * Live connection status, computed from vault key *names* only — values are
 * never decrypted here (Constitution §8: least privilege).
 */

const NOTE_COMPLETE_FIELDS_AR = 'أكمل الحقول الناقصة'
const NOTE_IG_NEEDS_FB_TOKEN_AR =
  'إنستجرام بيستخدم توكن صفحة فيسبوك — اربط فيسبوك الأول عشان يكتمل الاتصال'

/** Compute the status of every registered platform for one org (one vault read). */
export async function getPlatformStatuses(orgId: string): Promise<PlatformStatus[]> {
  const rows = await listSecretKeys(orgId)
  const present = new Set(rows.map((row) => row.key))
  return PLATFORM_ORDER.map((id) => computeStatus(id, present))
}

function computeStatus(id: PlatformId, present: Set<string>): PlatformStatus {
  const meta = PLATFORM_REGISTRY[id]
  const setKeys = meta.fields.map((f) => f.vaultKey).filter((key) => present.has(key))
  const missingKeys = meta.fields
    .filter((f) => f.required)
    .map((f) => f.vaultKey)
    .filter((key) => !present.has(key))

  // Instagram borrows the Facebook page token, so its "full connection" spans
  // another platform's key — surface that dependency instead of hiding it.
  if (id === 'instagram') {
    const hasBusinessId = present.has(SECRET_KEYS.instagramBusinessId)
    const hasFbToken = present.has(SECRET_KEYS.facebookPageToken)
    if (!hasFbToken) missingKeys.push(SECRET_KEYS.facebookPageToken)
    return {
      id,
      state: hasBusinessId ? (hasFbToken ? 'connected' : 'partial') : 'disconnected',
      setKeys,
      missingKeys,
      noteAr: hasFbToken ? null : NOTE_IG_NEEDS_FB_TOKEN_AR,
    }
  }

  const state =
    missingKeys.length === 0 ? 'connected' : setKeys.length > 0 ? 'partial' : 'disconnected'
  return {
    id,
    state,
    setKeys,
    missingKeys,
    noteAr: state === 'partial' ? NOTE_COMPLETE_FIELDS_AR : null,
  }
}

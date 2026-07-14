import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { getStorageBucket } from '@/lib/env'
import type { ObjectStore } from './object-store'

const isStr = (v: string | null | undefined): v is string => Boolean(v)

/** Supabase Storage backend (fallback when R2 isn't configured). */
export class SupabaseStore implements ObjectStore {
  async presignGet(keys: Array<string | null | undefined>, ttlSeconds: number): Promise<Map<string, string>> {
    const map = new Map<string, string>()
    const unique = [...new Set(keys.filter(isStr))]
    if (!unique.length) return map
    const admin = createSupabaseAdminClient()
    const { data } = await admin.storage.from(getStorageBucket()).createSignedUrls(unique, ttlSeconds)
    for (const item of data ?? []) {
      // supabase-js is inconsistent across versions: the batch endpoint may return
      // `signedURL` (uppercase) while the single-URL method uses `signedUrl`.
      const rec = item as { path?: string; signedUrl?: string; signedURL?: string }
      const url = rec.signedUrl ?? rec.signedURL
      if (url && rec.path) map.set(rec.path, url)
    }
    return map
  }

  async remove(keys: Array<string | null | undefined>): Promise<void> {
    const unique = [...new Set(keys.filter(isStr))]
    if (!unique.length) return
    const admin = createSupabaseAdminClient()
    await admin.storage.from(getStorageBucket()).remove(unique)
  }
}

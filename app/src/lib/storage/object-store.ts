import { getR2Config } from '@/lib/env'
import { R2Store } from './r2-store'
import { SupabaseStore } from './supabase-store'

/**
 * Clip media storage behind one port (Constitution §2/§A2 — external systems
 * behind an interface). Adding/swapping a backend is a new adapter + one line in
 * the factory, never an edit to the callers (dashboard preview + delete).
 */
export interface ObjectStore {
  /** Time-limited read URLs for private objects, keyed by object key. */
  presignGet(keys: Array<string | null | undefined>, ttlSeconds: number): Promise<Map<string, string>>
  /** Best-effort delete of objects from the backing store. */
  remove(keys: Array<string | null | undefined>): Promise<void>
}

/** The active storage backend: Cloudflare R2 when configured, else Supabase Storage. */
export function getObjectStore(): ObjectStore {
  const r2 = getR2Config()
  return r2 ? new R2Store(r2) : new SupabaseStore()
}

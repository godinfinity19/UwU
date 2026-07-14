import type { R2Config } from '@/lib/env'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { presignGetUrl, signedDeleteRequest } from './sigv4'
import type { ObjectStore } from './object-store'

const isStr = (v: string | null | undefined): v is string => Boolean(v)

// Quantize signing time so repeated renders inside the same window produce
// byte-identical URLs — the browser can then cache the media instead of
// re-downloading it under a fresh signature on every poll/rerender.
const PRESIGN_BUCKET_SEC = 15 * 60
const PRESIGN_BUCKET_MS = PRESIGN_BUCKET_SEC * 1000

/** Cloudflare R2 backend (S3-compatible). Presign is pure compute; delete is a
 *  signed DELETE per object, best-effort so one failure can't block the rest. */
export class R2Store implements ObjectStore {
  constructor(private readonly cfg: R2Config) {}

  async presignGet(keys: Array<string | null | undefined>, ttlSeconds: number): Promise<Map<string, string>> {
    // Floor to the bucket start + pad the TTL by one bucket: every URL stays
    // valid ≥ the requested TTL even when signed at the very end of a bucket.
    const bucketStart = new Date(Math.floor(Date.now() / PRESIGN_BUCKET_MS) * PRESIGN_BUCKET_MS)
    const map = new Map<string, string>()
    for (const key of new Set(keys.filter(isStr))) {
      map.set(key, presignGetUrl(this.cfg, key, ttlSeconds + PRESIGN_BUCKET_SEC, bucketStart))
    }
    return map
  }

  async remove(keys: Array<string | null | undefined>): Promise<void> {
    await Promise.all(
      [...new Set(keys.filter(isStr))].map(async (key) => {
        try {
          const { url, headers } = signedDeleteRequest(this.cfg, key)
          await resilientFetch(url, { method: 'DELETE', headers, signal: AbortSignal.timeout(10000) })
        } catch (e) {
          console.error(`[storage] R2 delete ${key} failed:`, e instanceof Error ? e.message : e)
        }
      }),
    )
  }
}

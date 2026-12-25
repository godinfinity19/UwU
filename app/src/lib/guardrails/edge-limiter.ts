import 'server-only'

import { getCloudflareContext } from '@opennextjs/cloudflare'

import { remoteLimiter } from '@/lib/edge/remote'
import { servedBy } from '@/lib/served-by'
import { reportServerTrouble } from '@/lib/observability/server'

/**
 * The Workers Rate Limiting binding (`ratelimits` in the Wrangler files), typed
 * by the one method we call. Its counters are shared by every isolate in a
 * Cloudflare location and are approximate — a burst can pass a little over
 * the limit while counts update (developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit).
 */
export type SharedLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> }

/** The binding the sign-in, sign-up and recovery actions share, keyed per action. */
export const AUTH_LIMITER = 'AUTH_RATE_LIMITER'

/**
 * The binding every call to a customer's engine passes, keyed per person (`lib/engines/access.ts` `paced`), and a managed
 * server's agent, keyed per address: its limit is that door's too, which the door's test holds.
 */
export const ENGINE_LIMITER = 'ENGINE_RATE_LIMITER'

/**
 * The binding the stretches of a run's own file pass on their way to its engine, keyed per person (`pacedUpload`), what
 * a gallery of clips shows, keyed per person apart from them (`pacedFiles`), and
 * Rust Ops' hosting door, keyed per address: its limit is the door's too, which the door's test holds to `limits.json`.
 */
export const UPLOAD_LIMITER = 'UPLOAD_RATE_LIMITER'

export const SHARED_LIMITERS = [AUTH_LIMITER, ENGINE_LIMITER, UPLOAD_LIMITER] as const
export type SharedLimiterName = (typeof SHARED_LIMITERS)[number]

const isSharedLimiter = (value: unknown): value is SharedLimiter =>
  typeof value === 'object' && value !== null && typeof Reflect.get(value, 'limit') === 'function'

/**
 * The named binding, asked through the Worker's edge door on our own server, or `undefined` elsewhere off
 * the Worker: `next dev`, `next start` and the tests have no Cloudflare context, and the per-isolate limit
 * alone applies there. On the Worker a missing binding is a deployment mistake, so
 * it is told instead of passing quietly.
 */
export function sharedLimiter(name: SharedLimiterName): SharedLimiter | undefined {
  if (servedBy() === 'ovh') return remoteLimiter(name)
  let env: object
  try {
    env = getCloudflareContext().env
  } catch {
    return undefined
  }
  const candidate: unknown = Reflect.get(env, name)
  if (isSharedLimiter(candidate)) return candidate
  reportServerTrouble('worker.binding', `[rate-limit] binding ${name} is missing on this Worker; only the per-isolate limit applies`, 'error', { binding: name, why: 'missing' })
  return undefined
}

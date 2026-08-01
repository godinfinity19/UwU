import 'server-only'

import type { z } from 'zod'
import { resilientFetch } from '@/lib/net/resilient-fetch'

/**
 * The Meta Graph base and the two fetch helpers every Meta call shares.
 *
 * Extracted from `providers.ts` when the page picker arrived: `meta-pages.ts`
 * needs the identical base URL and the identical parse-or-throw behaviour, and
 * importing them from `providers.ts` while `providers.ts` imports the picker's
 * derivation would be a cycle. A third module both can depend on is the ordinary
 * fix — and it puts the pinned API version in exactly one place, which matters
 * more than it looks: v25 is where Meta REMOVED the impressions metrics, and the
 * next version bump will want a single line to change.
 */

export const GRAPH_VERSION = 'v25.0'
export const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`

export const TOKEN_TIMEOUT_MS = 12000

/** now + seconds → unix ms, or null when the platform doesn't report expiry. */
export function expiresAtFrom(seconds: number | null | undefined): number | null {
  return typeof seconds === 'number' && seconds > 0 ? Date.now() + seconds * 1000 : null
}

export async function postForm<T>(
  url: string,
  body: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<T> {
  const res = await resilientFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
  })
  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(`token exchange failed (${res.status}): ${JSON.stringify(json)?.slice(0, 300)}`)
  }
  return schema.parse(json)
}

export async function getJson<T>(url: string, schema: z.ZodType<T>): Promise<T> {
  const res = await resilientFetch(url, { signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS) })
  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(`request failed (${res.status}): ${JSON.stringify(json)?.slice(0, 300)}`)
  }
  return schema.parse(json)
}

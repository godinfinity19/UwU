import { timingSafeEqual } from 'node:crypto'

import { z } from 'zod'

/**
 * Authentication for the scheduler tick (`POST /api/cron/publish-due`).
 *
 * Why the caller names its org (ISSUES `SEC-4`): the shared secret is a per-org
 * value in the vault, so without an org id the route used to query EVERY due post
 * with the admin client first and work out afterwards which of them the secret
 * was good for. A wrong secret still cost a full admin query and still got a
 * `200 { published: 0 }` — a misconfigured schedule looked healthy while it
 * published nothing. With the org named, the route reads exactly one vault row,
 * compares, and refuses with `401` before touching `posts` at all.
 *
 * Pure: the vault read is injected, so the decision is testable.
 */

export const TICK_SECRET_HEADER = 'x-rf-secret'

const tickBodySchema = z.object({ orgId: z.string().uuid() })

export type TickAuth =
  | { ok: true; orgId: string }
  | { ok: false; reason: 'missing_secret' | 'bad_body' | 'no_secret_configured' | 'secret_mismatch' }

/** Constant-time comparison; a length difference is also a mismatch (§8). */
export function secretsMatch(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/**
 * @param presentedSecret the `x-rf-secret` header, or null when absent
 * @param body            the parsed JSON body (unknown until validated)
 * @param lookupSecret    reads the org's pipeline webhook secret from the vault
 */
export async function authenticateTick(
  presentedSecret: string | null,
  body: unknown,
  lookupSecret: (orgId: string) => Promise<string | null>,
): Promise<TickAuth> {
  if (!presentedSecret) return { ok: false, reason: 'missing_secret' }

  const parsed = tickBodySchema.safeParse(body)
  if (!parsed.success) return { ok: false, reason: 'bad_body' }

  const expected = await lookupSecret(parsed.data.orgId)
  if (!expected) return { ok: false, reason: 'no_secret_configured' }
  if (!secretsMatch(expected, presentedSecret)) return { ok: false, reason: 'secret_mismatch' }

  return { ok: true, orgId: parsed.data.orgId }
}

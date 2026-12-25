import { z } from 'zod'

/** How long after signing in the hand-over may be pressed. */
export const FRESH_FOR_MS = 10 * 60 * 1000

/** Entries of `amr` that are no proof of who is there: a renewed token and a visitor with no account. */
const NOT_A_SIGN_IN = new Set(['token_refresh', 'anonymous'])

const claimsShape = z.object({
  sub: z.string(),
  amr: z.array(z.object({ method: z.string(), timestamp: z.number().int().positive() })),
})

/**
 * Whether this very session signed in within the last ten minutes, by the `amr` claim of its verified token: each entry
 * is a way the session proved who it is, dated in seconds when it did so, and a renewed token keeps the old date. The
 * person's `last_sign_in_at` is not read, since a sign-in on another device moves it. A token with no dated entry, or
 * with a date ahead of the clock, proves nothing.
 */
export function isFreshSignIn(claims: unknown, { userId, now }: { userId: string; now: number }): boolean {
  const read = claimsShape.safeParse(claims)
  if (!read.success || read.data.sub !== userId) return false
  const times = read.data.amr.filter((entry) => !NOT_A_SIGN_IN.has(entry.method)).map((entry) => entry.timestamp * 1000)
  if (times.length === 0 || times.some((time) => time > now)) return false
  return now - Math.max(...times) <= FRESH_FOR_MS
}

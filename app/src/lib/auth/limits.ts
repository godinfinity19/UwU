import 'server-only'

import { headers } from 'next/headers'

import { AUTH_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter'
import { rateLimit, withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit'
import { callerAddress } from '@/lib/net/caller-address'

/**
 * How often the doors anyone can knock on may be tried without an account (ISSUES `SEC-6`), counted twice.
 *
 * One e-mail from one network gets a few tries, and the location's shared limiter adds its minute. And a network gets
 * some tries in all, whatever it types: with the first count alone every new e-mail came with tries of its own, so one
 * caller could try passwords on account after account, or spend on strangers the mails the whole service may send in an
 * hour, and then nobody could sign in by link, sign up or choose a new password.
 */

const MINUTE_MS = 60 * 1000

/** What a try spends: a guess at a password, or one of the hour's mails. */
type Spends = 'guess' | 'mail'

interface Door {
  readonly perEmail: RateLimitPolicy
  readonly spends: Spends
}

const DOORS = {
  login: { perEmail: { limit: 10, windowMs: 5 * MINUTE_MS }, spends: 'guess' },
  link: { perEmail: { limit: 5, windowMs: 10 * MINUTE_MS }, spends: 'mail' },
  signup: { perEmail: { limit: 5, windowMs: 10 * MINUTE_MS }, spends: 'mail' },
  reset: { perEmail: { limit: 5, windowMs: 10 * MINUTE_MS }, spends: 'mail' },
} as const satisfies Readonly<Record<string, Door>>

/**
 * A network's own count, in this process alone: the shared limiter knows one number, a few a minute, which would shut
 * out an office. Ten mails are a quarter of the forty the sign-in service sends in an hour (`GOTRUE_RATE_LIMIT_EMAIL_SENT`
 * in the database's stack).
 */
const PER_NETWORK: Readonly<Record<Spends, RateLimitPolicy>> = {
  guess: { limit: 30, windowMs: 10 * MINUTE_MS },
  mail: { limit: 10, windowMs: 60 * MINUTE_MS },
}

/** Whether `email` may be tried once more at this door by whoever asks. The network's count comes first: refused there, a caller opens no more windows. */
export async function mayKnock(door: keyof typeof DOORS, email: string): Promise<boolean> {
  const { perEmail, spends } = DOORS[door]
  const network = callerAddress(await headers())
  const { limit, windowMs } = PER_NETWORK[spends]
  if (!rateLimit(`sign-in ${spends}:${network}`, limit, windowMs).allowed) return false
  return withinLimits(`${door}:${email.toLowerCase()}:${network}`, perEmail, sharedLimiter(AUTH_LIMITER))
}

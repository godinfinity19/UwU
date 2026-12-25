import { ALL_NAV } from '@/lib/nav'
import { safeRedirectPath } from '@/lib/net/safe-redirect'

/**
 * Where a person lands after signing in.
 *
 * A sign-in that started somewhere — an invitation link, the change-password
 * page a reset e-mail points at — has to come back there, or the person lands
 * on the overview and the invitation is lost (ISSUES `BUG-10`). The value
 * arrives in a query string, so it is untrusted: it goes through
 * `safeRedirectPath` (parsed against a sentinel origin, so `//evil.example` and
 * `/\evil.example` cannot leave this site) and must sit under one of the
 * dashboard's own pages or an invitation. Anything else is the overview.
 */

export const DEFAULT_LANDING = '/overview'

/** The dashboard's pages (one list, `lib/nav.ts`) and the invitation route. */
const LANDING_PREFIXES: readonly string[] = [...ALL_NAV.map((item) => item.href), '/invite']

export function landingPath(raw: unknown): string {
  return safeRedirectPath(typeof raw === 'string' ? raw : null, LANDING_PREFIXES) ?? DEFAULT_LANDING
}

/**
 * `/auth/callback`, carrying the landing page only when it is not the default —
 * so an ordinary sign-in sends exactly the redirect it always has, and only an
 * invitation or a reset adds `?next=`.
 */
export function callbackUrl(origin: string, landing: string): string {
  const base = `${origin}/auth/callback`
  return landing === DEFAULT_LANDING ? base : `${base}?next=${encodeURIComponent(landing)}`
}

/**
 * The sign-in page after a sign-in that did not go through: why (`sign-in-errors`), and where it started, so the next
 * try still lands there. Without it an invited person who tried again landed on the overview.
 */
export function loginAgainUrl(base: string, reason: string, next: unknown): string {
  const landing = landingPath(next)
  const kept = landing === DEFAULT_LANDING ? '' : `&next=${encodeURIComponent(landing)}`
  return `${base}/login?error=${reason}${kept}`
}

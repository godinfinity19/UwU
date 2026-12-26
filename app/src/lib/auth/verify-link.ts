import 'server-only'

import { z } from 'zod'

import { databaseFetch, doorHeaders, type DatabaseHome } from '@/lib/database/door'
import { isAtHome } from '@/lib/database/phase'
import { databaseHome, databasePhase, findDatabaseHome } from '@/lib/env'
import { reportServerTrouble } from '@/lib/observability/server'

/**
 * ── A mail's link, relayed to our own sign-in service ──
 *
 * Our sign-in service writes its mails' links to the dashboard (`/auth/verify`), since its own address answers nobody
 * without the door key. The link is relayed server side and only one answer is taken back: a redirect to our own
 * callback with a code, which only the browser that asked for the mail can trade (PKCE). No token hash is verified
 * here, which would sign in whichever browser opened the link.
 */

/** GoTrue's words for the link of a mail (`EmailOtpType` of auth-js). */
const linkSchema = z.object({
  token: z.string().min(1).max(512),
  type: z.enum(['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email']),
  redirect_to: z.string().max(2048).optional(),
})

export type MailLink = z.infer<typeof linkSchema>

/** The link's parameters, or null when they are not a mail link's. */
export function mailLinkOf(params: URLSearchParams): MailLink | null {
  const parsed = linkSchema.safeParse(Object.fromEntries(params))
  return parsed.success ? parsed.data : null
}

/** What the callback is given: the code, and the page the sign-in started from. */
export type Traded = { readonly code: string; readonly next: string | null }

const TIMEOUT_MS = 5_000
const CALLBACK_PATH = '/auth/callback'

/** The answer's `Location`, taken only when it is our own callback's with a code and no error; origins compared whole. */
function callbackAnswer(location: string | null, dashboardOrigin: string): Traded | null {
  if (!location || !URL.canParse(location)) return null
  const url = new URL(location)
  if (url.origin !== new URL(dashboardOrigin).origin || url.pathname !== CALLBACK_PATH) return null
  const fragment = new URLSearchParams(url.hash.slice(1))
  if (url.searchParams.has('error') || fragment.has('error')) return null
  const code = url.searchParams.get('code')
  return code ? { code, next: url.searchParams.get('next') } : null
}

async function ask(home: DatabaseHome, link: MailLink): Promise<Response> {
  const query = new URLSearchParams({ token: link.token, type: link.type })
  if (link.redirect_to) query.set('redirect_to', link.redirect_to)
  const headers = { apikey: home.anonKey, ...doorHeaders(home) }
  const send = databaseFetch((input, init) => fetch(input, init))
  return send(`${home.url}/auth/v1/verify?${query.toString()}`, { headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
}

/** The code the link gives, or null: the phase is not ours, the link is spent, or the service did not answer. */
export async function tradeMailLink(link: MailLink, dashboardOrigin: string): Promise<Traded | null> {
  if (!isAtHome(databasePhase()) || !findDatabaseHome()) return null
  try {
    const answer = await ask(databaseHome(), link)
    if (answer.status >= 500) tell(`answered HTTP ${answer.status}`)
    return callbackAnswer(answer.headers.get('location'), dashboardOrigin)
  } catch (error) {
    // the name alone: a network error's message can quote the address, and the address holds the token
    tell(error instanceof Error ? error.name : 'unknown error')
    return null
  }
}

function tell(why: string): void {
  reportServerTrouble('auth.sign-in', `[auth] a mail's link could not be relayed: ${why}`, 'error', { step: 'verify' })
}

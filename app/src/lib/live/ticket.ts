/**
 * A ticket opens one live connection (ADR-091, rule 2 as amended on
 * 2026-10-26). The dashboard mints it at `/api/live/ticket` once the session
 * and the membership are checked, the same gate every page passes, and the
 * Worker verifies it before a socket reaches a room. It names one organisation
 * and one person, lives a minute, and opens nothing else: no Supabase token
 * ever reaches the browser, and the Worker never touches the session.
 *
 * Framework-free on purpose: the Worker's own entry bundles it, outside Next.
 */

import { alive, readTicket, signTicket } from '../crypto/signed-ticket'

export const LIVE_TICKET_TTL_SECONDS = 60

/** The signing key's own `info`: derived from the vault key, never shared with another kind of ticket. */
const KEY_INFO = 'uwumat9 live ticket v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type LiveTicketClaims = { orgId: string; userId: string; expiresAt: number }

function claimsOf(value: object): LiveTicketClaims | null {
  const orgId: unknown = Reflect.get(value, 'o')
  const userId: unknown = Reflect.get(value, 'u')
  const expiresAt: unknown = Reflect.get(value, 'e')
  if (typeof orgId !== 'string' || !UUID.test(orgId)) return null
  if (typeof userId !== 'string' || !UUID.test(userId)) return null
  if (typeof expiresAt !== 'number' || !Number.isInteger(expiresAt)) return null
  return { orgId, userId, expiresAt }
}

/** A ticket for one socket to one organisation's room, valid for a minute from `now`. */
export async function mintLiveTicket(
  secret: Uint8Array,
  subject: { orgId: string; userId: string },
  now: number = Date.now(),
): Promise<string> {
  if (!UUID.test(subject.orgId) || !UUID.test(subject.userId)) {
    throw new Error('A live ticket names an organisation and a person by their ids.')
  }
  return signTicket(secret, KEY_INFO, { o: subject.orgId, u: subject.userId, e: Math.floor(now / 1000) + LIVE_TICKET_TTL_SECONDS })
}

/** The ticket's claims when it is ours, intact and inside its minute; null otherwise. */
export async function verifyLiveTicket(
  secret: Uint8Array,
  ticket: string,
  now: number = Date.now(),
): Promise<LiveTicketClaims | null> {
  const value = await readTicket(secret, KEY_INFO, ticket)
  const claims = value ? claimsOf(value) : null
  return claims && alive(claims.expiresAt, LIVE_TICKET_TTL_SECONDS, now) ? claims : null
}

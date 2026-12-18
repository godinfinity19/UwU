import { alive, readTicket, signTicket } from '../crypto/signed-ticket'

/**
 * ── The ticket in the address a platform fetches a clip from (ADR-172) ──────
 *
 * Meta keeps no byte of a request the Worker cuts, and no request of ours may carry more than 95 MiB (BUG-61), so a
 * larger clip goes to Meta as an address it fetches the clip from itself (`clip-fetch.ts`). The ticket in that address
 * names one publication of one organisation and the size of its clip, and lives half an hour: long enough for Meta to
 * fetch a clip it was handed, short enough that an address that leaked is soon nothing. Its key is derived from the
 * vault key with an `info` of its own, never shared with another kind of ticket (`lib/crypto/signed-ticket.ts`).
 */

export const CLIP_TICKET_TTL_SECONDS = 30 * 60

const KEY_INFO = 'uwumat9 clip fetch v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ClipTicketClaims = { readonly orgId: string; readonly publicationId: string; readonly bytes: number; readonly expiresAt: number }

const isSize = (bytes: unknown): bytes is number => typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0

function claimsOf(value: object): ClipTicketClaims | null {
  const orgId: unknown = Reflect.get(value, 'o')
  const publicationId: unknown = Reflect.get(value, 'p')
  const bytes: unknown = Reflect.get(value, 'b')
  const expiresAt: unknown = Reflect.get(value, 'e')
  if (typeof orgId !== 'string' || !UUID.test(orgId)) return null
  if (typeof publicationId !== 'string' || !UUID.test(publicationId)) return null
  if (!isSize(bytes)) return null
  if (typeof expiresAt !== 'number' || !Number.isInteger(expiresAt)) return null
  return { orgId, publicationId, bytes, expiresAt }
}

/** A ticket for fetching one publication's clip, of `bytes` bytes, for half an hour from `now`. */
export async function mintClipTicket(
  secret: Uint8Array,
  subject: { readonly orgId: string; readonly publicationId: string; readonly bytes: number },
  now: number = Date.now(),
): Promise<string> {
  if (!UUID.test(subject.orgId) || !UUID.test(subject.publicationId) || !isSize(subject.bytes)) {
    throw new Error('A clip ticket names an organisation and a publication by their ids, and a size in whole bytes.')
  }
  const expiresAt = Math.floor(now / 1000) + CLIP_TICKET_TTL_SECONDS
  return signTicket(secret, KEY_INFO, { o: subject.orgId, p: subject.publicationId, b: subject.bytes, e: expiresAt })
}

/** The ticket's claims when it is ours, intact and inside its half hour; null otherwise. */
export async function verifyClipTicket(secret: Uint8Array, ticket: string, now: number = Date.now()): Promise<ClipTicketClaims | null> {
  const value = await readTicket(secret, KEY_INFO, ticket)
  const claims = value ? claimsOf(value) : null
  return claims && alive(claims.expiresAt, CLIP_TICKET_TTL_SECONDS, now) ? claims : null
}

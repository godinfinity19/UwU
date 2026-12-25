import { alive, readTicket, signTicket } from '../crypto/signed-ticket'

/**
 * ── The ticket in the address Instagram fetches a kept cover from ──
 *
 * A clip's ticket's twin (`clip-ticket.ts`), with a key derived under an `info` of its own, so neither opens what the
 * other names. It names one publication of one organisation and lives six hours, as long as Supabase's signed address
 * did: Meta fetches the cover while it processes the Reel, within minutes.
 */

/** The file name a cover is fetched under, which tells the route a cover's address from a clip's. */
export const COVER_FILE_NAME = 'cover.jpg'

export const COVER_TICKET_TTL_SECONDS = 6 * 60 * 60

const KEY_INFO = 'uwumat9 cover fetch v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type CoverTicketClaims = { readonly orgId: string; readonly publicationId: string; readonly expiresAt: number }

function claimsOf(value: object): CoverTicketClaims | null {
  const orgId: unknown = Reflect.get(value, 'o')
  const publicationId: unknown = Reflect.get(value, 'p')
  const expiresAt: unknown = Reflect.get(value, 'e')
  if (typeof orgId !== 'string' || !UUID.test(orgId)) return null
  if (typeof publicationId !== 'string' || !UUID.test(publicationId)) return null
  if (typeof expiresAt !== 'number' || !Number.isInteger(expiresAt)) return null
  return { orgId, publicationId, expiresAt }
}

/** A ticket for fetching one publication's kept cover, for six hours from `now`. */
export async function mintCoverTicket(
  secret: Uint8Array,
  subject: { readonly orgId: string; readonly publicationId: string },
  now: number = Date.now(),
): Promise<string> {
  if (!UUID.test(subject.orgId) || !UUID.test(subject.publicationId)) {
    throw new Error('A cover ticket names an organisation and a publication by their ids.')
  }
  const expiresAt = Math.floor(now / 1000) + COVER_TICKET_TTL_SECONDS
  return signTicket(secret, KEY_INFO, { o: subject.orgId, p: subject.publicationId, e: expiresAt })
}

/** The ticket's claims when it is ours, intact and inside its six hours; null otherwise. */
export async function verifyCoverTicket(secret: Uint8Array, ticket: string, now: number = Date.now()): Promise<CoverTicketClaims | null> {
  const value = await readTicket(secret, KEY_INFO, ticket)
  const claims = value ? claimsOf(value) : null
  return claims && alive(claims.expiresAt, COVER_TICKET_TTL_SECONDS, now) ? claims : null
}

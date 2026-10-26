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

import { fromBase64Url, toBase64Url } from './base64url'

export const LIVE_TICKET_TTL_SECONDS = 60

/** How far two machines' clocks may disagree before a ticket looks minted in the future. */
const CLOCK_SKEW_SECONDS = 5
const VERSION = 'v1'
const KEY_INFO = 'uwumat9 live ticket v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type LiveTicketClaims = { orgId: string; userId: string; expiresAt: number }

const encoder = new TextEncoder()

/**
 * The signing key, derived from the vault key with HKDF and an `info` of its
 * own, so no new secret has to be set and the two uses never share a key.
 */
async function signingKey(secret: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encoder.encode(KEY_INFO) },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  )
}

function parseClaims(payload: string): LiveTicketClaims | null {
  const bytes = fromBase64Url(payload)
  if (!bytes) return null
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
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
  const claims = { o: subject.orgId, u: subject.userId, e: Math.floor(now / 1000) + LIVE_TICKET_TTL_SECONDS }
  const signed = `${VERSION}.${toBase64Url(encoder.encode(JSON.stringify(claims)))}`
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret), encoder.encode(signed))
  return `${signed}.${toBase64Url(new Uint8Array(signature))}`
}

/** The ticket's claims when it is ours, intact and inside its minute; null otherwise. */
export async function verifyLiveTicket(
  secret: Uint8Array,
  ticket: string,
  now: number = Date.now(),
): Promise<LiveTicketClaims | null> {
  const parts = ticket.split('.')
  if (parts.length !== 3) return null
  const [version, payload, signaturePart] = parts
  if (version !== VERSION || !payload || !signaturePart) return null
  const signature = fromBase64Url(signaturePart)
  if (!signature) return null
  const intact = await crypto.subtle.verify(
    'HMAC',
    await signingKey(secret),
    signature,
    encoder.encode(`${version}.${payload}`),
  )
  if (!intact) return null
  const claims = parseClaims(payload)
  if (!claims) return null
  const nowSeconds = Math.floor(now / 1000)
  if (claims.expiresAt <= nowSeconds) return null
  if (claims.expiresAt > nowSeconds + LIVE_TICKET_TTL_SECONDS + CLOCK_SKEW_SECONDS) return null
  return claims
}

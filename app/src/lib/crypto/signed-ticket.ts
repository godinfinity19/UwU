/**
 * A short signed ticket: its claims as base64url JSON, signed with HMAC-SHA256 under a key derived from the vault key
 * with HKDF and an `info` of each kind's own, so no new secret has to be set and two kinds never share a key. Written
 * `v1.<claims>.<signature>`. The live socket's ticket (`lib/live/ticket.ts`) and the address a platform fetches a clip
 * from (`lib/publishing/clip-ticket.ts`) are two kinds; each reads its own claims and its own lifetime.
 *
 * Framework-free on purpose: the Worker's own entry bundles the live ticket through it.
 */

import { fromBase64Url, toBase64Url } from './base64url'

const VERSION = 'v1'
/** How far two machines' clocks may disagree before a ticket looks minted in the future. */
const CLOCK_SKEW_SECONDS = 5

const encoder = new TextEncoder()

/**
 * Whether a ticket that ends at `expiresAt` (seconds since the epoch) is inside its life at `now` (milliseconds): not
 * ended, and not ending later than a ticket of its kind could, which only a ticket minted in the future would.
 */
export function alive(expiresAt: number, lifetimeSeconds: number, now: number): boolean {
  const nowSeconds = Math.floor(now / 1000)
  return expiresAt > nowSeconds && expiresAt <= nowSeconds + lifetimeSeconds + CLOCK_SKEW_SECONDS
}

async function signingKey(secret: Uint8Array, info: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encoder.encode(info) },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  )
}

/** A ticket of the kind `info` names, carrying `claims`. */
export async function signTicket(secret: Uint8Array, info: string, claims: Readonly<Record<string, unknown>>): Promise<string> {
  const signed = `${VERSION}.${toBase64Url(encoder.encode(JSON.stringify(claims)))}`
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret, info), encoder.encode(signed))
  return `${signed}.${toBase64Url(new Uint8Array(signature))}`
}

/**
 * A ticket's claims as an object when the ticket is of the kind `info` names and intact (its signature checked by
 * `crypto.subtle.verify`, which compares in constant time); null otherwise. What the claims say is the caller's to read.
 */
export async function readTicket(secret: Uint8Array, info: string, ticket: string): Promise<object | null> {
  const parts = ticket.split('.')
  if (parts.length !== 3) return null
  const [version, payload, signaturePart] = parts
  if (version !== VERSION || !payload || !signaturePart) return null
  const signature = fromBase64Url(signaturePart)
  if (!signature) return null
  const intact = await crypto.subtle.verify('HMAC', await signingKey(secret, info), signature, encoder.encode(`${version}.${payload}`))
  if (!intact) return null
  const bytes = fromBase64Url(payload)
  if (!bytes) return null
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return typeof value === 'object' && value !== null ? value : null
  } catch {
    return null
  }
}

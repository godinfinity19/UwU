import { sameText } from './compare'

/**
 * How a workflow we install proves a run event is its own (ADR-091 rule 6): an
 * HMAC-SHA256 of `<timestamp>.<body>` keyed with the connection's webhook
 * secret, sent as `x-uwu-signature: v1=<hex>` beside `x-uwu-timestamp: <unix
 * seconds>`. n8n's Crypto node and Make's `sha256(text; "hex"; key)` both make
 * it. Framework-free.
 */

export const RUN_TIMESTAMP_HEADER = 'x-uwu-timestamp'
export const RUN_SIGNATURE_HEADER = 'x-uwu-signature'

/** How far a signed event's time may stray from ours; past it, a captured event cannot be replayed. */
export const RUN_EVENT_TOLERANCE_SECONDS = 300

const TIMESTAMP = /^\d{1,12}$/
const encoder = new TextEncoder()

async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function readTimestamp(header: string | null): number | null {
  const text = header?.trim() ?? ''
  return TIMESTAMP.test(text) ? Number(text) : null
}

/** The signature header's value for an event: what our tests and the workflow templates send. */
export async function signRunEvent(secret: string, timestamp: number, body: string): Promise<string> {
  return `v1=${await hmacHex(secret, `${timestamp}.${body}`)}`
}

/** Whether a timestamp header is well formed and inside the window, checked before any key is read. */
export function isFreshRunTimestamp(header: string | null, now: number = Date.now()): boolean {
  const timestamp = readTimestamp(header)
  return timestamp !== null && Math.abs(Math.floor(now / 1000) - timestamp) <= RUN_EVENT_TOLERANCE_SECONDS
}

export type RunSignatureVerdict = 'valid' | 'stale' | 'invalid'

/** Whether a run event was signed with this secret over this body, inside the replay window. */
export async function verifyRunSignature(
  secret: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  body: string,
  now: number = Date.now(),
): Promise<RunSignatureVerdict> {
  const timestamp = readTimestamp(timestampHeader)
  if (timestamp === null || !signatureHeader) return 'invalid'
  if (!isFreshRunTimestamp(timestampHeader, now)) return 'stale'
  const expected = await signRunEvent(secret, timestamp, body)
  return sameText(signatureHeader.trim().toLowerCase(), expected) ? 'valid' : 'invalid'
}

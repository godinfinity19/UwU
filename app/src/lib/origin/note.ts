/**
 * A note between the Worker and our own server, in one header: whoever reads it knows that a holder
 * of this installation's vault key wrote it within the last minute, for this one message. Its claims
 * travel in it. What it is bound to (a method, a path, a body's digest) does not: the reader takes
 * that from the message itself, so a note moved to another message is worth nothing.
 *
 * Each door has a key of its own, so neither opens the other's. Framework-free: the Worker's entry
 * and our server's front bundle it.
 */
import { fromBase64Url, toBase64Url } from '../crypto/base64url'

const VERSION = 'v1'

/** How far the two clocks may stand apart, and so for how long a note is good. */
export const NOTE_TOLERANCE_MS = 60_000

const INFO = {
  /** a visitor's request, passed on by the Worker */
  forward: 'uwumat9 forwarded request v1',
  /** our server asking the Worker for what only Cloudflare holds */
  edge: 'uwumat9 edge door v1',
} as const

export type NotePurpose = keyof typeof INFO

export type NoteReading =
  | { readonly ok: true; readonly claims: string }
  | { readonly ok: false; readonly why: 'missing' | 'altered' | 'stale' }

/** The key of one door, derived from the vault key. */
export async function noteKey(secret: Uint8Array, purpose: NotePurpose): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  const info = new TextEncoder().encode(INFO[purpose])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  )
}

const kept = new Map<string, CryptoKey>()

/**
 * That key, derived once for as long as this isolate or process lives. The key is kept and never its
 * promise: a Worker may not wait in one request for what another request began.
 */
export async function keptNoteKey(secret: Uint8Array, purpose: NotePurpose): Promise<CryptoKey> {
  const name = `${purpose}:${toBase64Url(secret)}`
  const key = kept.get(name) ?? (await noteKey(secret, purpose))
  kept.set(name, key)
  return key
}

/** What the seal covers. JSON keeps the parts apart: no two lists of texts are written alike. */
const sealed = (at: string, claims: string, bound: readonly string[]): Uint8Array =>
  new TextEncoder().encode(JSON.stringify([VERSION, at, claims, ...bound]))

type Written = { readonly claims: string; readonly bound: readonly string[]; readonly now: number }

export async function writeNote(key: CryptoKey, { claims, bound, now }: Written): Promise<string> {
  const at = now.toString(36)
  const seal = await crypto.subtle.sign('HMAC', key, sealed(at, claims, bound))
  const carried = toBase64Url(new TextEncoder().encode(claims))
  return [VERSION, at, carried, toBase64Url(new Uint8Array(seal))].join('.')
}

/**
 * The claims of a note, once its seal holds. The seal is compared by Web Crypto, in a time that says
 * nothing of where it differs, and before the clock is looked at: only who held a real note is told
 * that it is stale.
 */
export async function readNote(
  key: CryptoKey,
  note: string | null,
  { bound, now }: Omit<Written, 'claims'>,
): Promise<NoteReading> {
  if (note === null) return { ok: false, why: 'missing' }
  const [version, at, carried, seal, ...more] = note.split('.')
  const bytes = fromBase64Url(carried ?? '')
  const given = fromBase64Url(seal ?? '')
  if (version !== VERSION || !at || !bytes || !given || more.length > 0)
    return { ok: false, why: 'altered' }
  const claims = new TextDecoder().decode(bytes)
  const holds = await crypto.subtle.verify('HMAC', key, given, sealed(at, claims, bound))
  if (!holds) return { ok: false, why: 'altered' }
  const age = Math.abs(now - Number.parseInt(at, 36))
  return age <= NOTE_TOLERANCE_MS ? { ok: true, claims } : { ok: false, why: 'stale' }
}

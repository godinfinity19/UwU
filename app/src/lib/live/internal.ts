import { toBase64Url } from '../crypto/base64url'
import { sameText } from './compare'

/**
 * The Worker's own calls into the app (ADR-091 rule 5): the minute's cron and
 * the health queue reach Next in process, through `/api/internal/*`. Two locks:
 * the Worker's entry answers that path with a 404 from outside, and the route
 * asks for this token, derived from the vault key with an `info` of its own, so
 * a deployment without the entry in front still leaves it shut.
 * Framework-free: the Worker's entry bundles it too.
 */

export const INTERNAL_PATH_PREFIX = '/api/internal/'
export const INTERNAL_HEALTH_PATH = '/api/internal/health'
/** the scheduler's half of the minute (ADR-117): publications a platform holds moved on, and the due ones started */
export const INTERNAL_PUBLISHING_PATH = '/api/internal/publishing'
/** full automation's half of the minute (ADR-139): sources looked at, new videos given jobs, and each due job moved */
export const INTERNAL_AUTOMATION_PATH = '/api/internal/automation'
/** the product's part of a server's handover (ADR-199): the intake of a server being handed over reported frozen */
export const INTERNAL_HANDOVER_PATH = '/api/internal/handover'
/** the Vault calls nobody answered, and the kept answers past their days (`lib/vault-functions/reconcile.ts`) */
export const INTERNAL_VAULT_PATH = '/api/internal/vault'

const INFO = 'uwumat9 internal calls v1'

export async function internalToken(secret: Uint8Array): Promise<string> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(INFO) },
    base,
    256,
  )
  return toBase64Url(new Uint8Array(bits))
}

/** Whether a request carries the internal token. */
export async function isInternalCall(request: Request, secret: Uint8Array): Promise<boolean> {
  return sameText(request.headers.get('authorization') ?? '', `Bearer ${await internalToken(secret)}`)
}

/** An internal call's body, null when it is not JSON: the route's own schema refuses it. */
export async function internalBody(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    // the caller's schema refuses null, so what was not JSON is answered 400 there
    return null
  }
}

/**
 * A request from the Worker to the app's internal route, signed with the token. It is handed
 * to Next in process and never sent, so nothing adds a Host header for it; without one the
 * middleware takes it for the apex and redirects it (ISSUES BUG-21).
 */
export function internalRequest(origin: string, token: string, path: string, body: unknown): Request {
  const url = new URL(path, origin)
  return new Request(url, {
    method: 'POST',
    headers: { host: url.host, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

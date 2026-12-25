import { toBase64Url } from '@/lib/crypto/base64url'
import { sha256Hex } from '@/lib/crypto/sha256'

/**
 * A consumer's credential: `Bearer <consumer id>.<secret>`, the secret 32 random bytes in base64url. Only the SHA-256
 * of the secret is kept, so it is shown once, when it is made. Framework-free.
 */

const BEARER = /^Bearer ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/

export type Credential = { readonly consumer: string; readonly secret: string }

export const readCredential = (authorization: string | null): Credential | null => {
  const read = BEARER.exec(authorization ?? '')
  return read ? { consumer: read[1]!, secret: read[2]! } : null
}

export const digestOfSecret = (secret: string): Promise<string> => sha256Hex(secret)

export async function mintSecret(): Promise<{ readonly secret: string; readonly digest: string }> {
  const secret = toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
  return { secret, digest: await digestOfSecret(secret) }
}

import crypto from 'node:crypto'
import { getEncryptionKey } from '@/lib/env'

/**
 * Authenticated encryption for secrets at rest (AES-256-GCM).
 * Used for platform OAuth tokens in `platform_accounts` (Constitution §8).
 * Ciphertext format: `v1.<iv>.<authTag>.<data>` (each part base64url).
 * Server-only — never import from client components.
 */

const ALGORITHM = 'aes-256-gcm'
const IV_BYTES = 12
const VERSION = 'v1'

const toB64 = (b: Buffer): string => b.toString('base64url')
const fromB64 = (s: string): Buffer => Buffer.from(s, 'base64url')

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, toB64(iv), toB64(tag), toB64(data)].join('.')
}

export function decryptSecret(payload: string): string {
  const key = getEncryptionKey()
  const [version, ivPart, tagPart, dataPart] = payload.split('.')
  if (version !== VERSION || !ivPart || !tagPart || !dataPart) {
    throw new Error('Invalid ciphertext format.')
  }
  const decipher = crypto.createDecipheriv(ALGORITHM, key, fromB64(ivPart))
  decipher.setAuthTag(fromB64(tagPart))
  const data = Buffer.concat([decipher.update(fromB64(dataPart)), decipher.final()])
  return data.toString('utf8')
}

/** True if a stored value looks like our ciphertext (vs legacy plaintext). */
export function isEncrypted(value: string): boolean {
  return value.startsWith(`${VERSION}.`)
}

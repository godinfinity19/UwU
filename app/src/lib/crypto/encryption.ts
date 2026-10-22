import crypto from 'node:crypto'
import { getEncryptionKey, getPreviousEncryptionKey } from '@/lib/env'

/**
 * Authenticated encryption for secrets at rest (AES-256-GCM).
 * Used by the secrets vault (`org_secrets`) and the n8n connection
 * (`n8n_connections.*_ciphertext`) to protect API keys / tokens (Constitution §8).
 * Server-only — never import from client components.
 *
 * ## Two formats, and why the second one exists
 *
 *   v1.<iv>.<authTag>.<data>          — legacy: the key is IMPLICIT
 *   v2.<keyId>.<iv>.<authTag>.<data>  — current: the key is NAMED
 *
 * `v1` was a *format* version, not a key version, and it left the system with no
 * way to change its master key: nothing on disk said which key had sealed it, so
 * introducing a second key meant guessing. A leaked key could then only be
 * answered by re-entering every secret in the product by hand.
 *
 * `v2` writes an 8-hex-character fingerprint of the key beside the ciphertext.
 * That is not a secret — it is a public label taken from a SHA-256 digest, and 4
 * bytes of a digest says nothing usable about a 32-byte key — but it makes
 * rotation ordinary: two keys can coexist, every row states which one opens it,
 * and `lib/crypto/rotate.ts` rewrites them a row at a time.
 *
 * v1 rows stay readable forever. They are not left behind either: the rotation
 * pass upgrades them to v2 as it goes, so the legacy branch drains instead of
 * accumulating.
 */

const ALGORITHM = 'aes-256-gcm'
const IV_BYTES = 12
/**
 * Pinned, not defaulted (ISSUES `SEC-28`). `createDecipheriv` with no
 * `authTagLength` accepts whatever length `setAuthTag` is handed — GCM allows
 * tags down to 4 bytes — and a shorter tag is proportionally easier to forge.
 * Our sealer always emits the full 16, so anything else is tampering, and the
 * cipher is told so up front rather than discovering it at `final()`.
 * `n8n/workflows/envelope.mjs` reads the same formats and pins the same value.
 */
const AUTH_TAG_BYTES = 16
const V1 = 'v1'
const V2 = 'v2'

const toB64 = (b: Buffer): string => b.toString('base64url')
const fromB64 = (s: string): Buffer => Buffer.from(s, 'base64url')

/** Public, non-secret label for a key — the first 4 bytes of its SHA-256. */
export function keyFingerprint(key: Buffer): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 8)
}

/**
 * Keys that may DECRYPT, active first. Only `getEncryptionKey()` ever encrypts;
 * the previous key exists solely so a rotation can read what it sealed.
 */
function decryptionKeys(): Buffer[] {
  const active = getEncryptionKey()
  const previous = getPreviousEncryptionKey()
  return previous ? [active, previous] : [active]
}

function seal(key: Buffer, plaintext: string): { iv: Buffer; tag: Buffer; data: Buffer } {
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return { iv, tag: cipher.getAuthTag(), data }
}

function open(key: Buffer, iv: Buffer, tag: Buffer, data: Buffer): string {
  /* Checked here as well as by the cipher: Node rejects a mismatched tag length
     inside `setAuthTag`, but with a message about the cipher's state, not about
     the data. A sentence naming the actual length is what the person reading a
     failed decrypt at 2am needs. */
  if (tag.length !== AUTH_TAG_BYTES) {
    throw new Error(`Invalid ciphertext: auth tag is ${tag.length} bytes, expected ${AUTH_TAG_BYTES}.`)
  }
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES })
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey()
  const { iv, tag, data } = seal(key, plaintext)
  return [V2, keyFingerprint(key), toB64(iv), toB64(tag), toB64(data)].join('.')
}

export function decryptSecret(payload: string): string {
  const parts = payload.split('.')

  if (parts[0] === V2) {
    const [, keyId, ivPart, tagPart, dataPart] = parts
    if (!keyId || !ivPart || !tagPart || !dataPart) throw new Error('Invalid ciphertext format.')

    const key = decryptionKeys().find((k) => keyFingerprint(k) === keyId)
    if (!key) {
      /* Naming the id is safe, and it is the only way to tell "the wrong key is
         configured" apart from "this data is corrupt" while standing in front of
         a deploy that has stopped decrypting. */
      throw new Error(
        `No configured key matches ciphertext key id ${keyId}. ` +
          'Set TOKEN_ENCRYPTION_KEY_PREVIOUS to the retiring key and run the rotation.',
      )
    }
    return open(key, fromB64(ivPart), fromB64(tagPart), fromB64(dataPart))
  }

  if (parts[0] === V1) {
    const [, ivPart, tagPart, dataPart] = parts
    if (!ivPart || !tagPart || !dataPart) throw new Error('Invalid ciphertext format.')

    /* v1 does not name its key, so each candidate is TRIED. That is safe rather
       than sloppy: GCM verifies the auth tag before returning anything, so a
       wrong key throws instead of handing back plausible garbage. */
    for (const key of decryptionKeys()) {
      try {
        return open(key, fromB64(ivPart), fromB64(tagPart), fromB64(dataPart))
      } catch {
        // wrong key for this row — try the next
      }
    }
    throw new Error('No configured key can decrypt this v1 ciphertext.')
  }

  throw new Error('Invalid ciphertext format.')
}

/**
 * True when the payload is already sealed by the ACTIVE key in the current
 * format — the rotation pass skips these, which is what makes it safe and cheap
 * to run twice. A v1 row always answers false: it is readable, but it still
 * carries no record of which key made it, and removing that gap is the point.
 */
export function isSealedWithActiveKey(payload: string): boolean {
  return payload.startsWith(`${V2}.${keyFingerprint(getEncryptionKey())}.`)
}

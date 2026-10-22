/**
 * Read the project's secret-at-rest envelopes. Pure: text and keys in, plaintext
 * out — no database, no filesystem, no network.
 *
 * It lives in its own file for the reason ADR-048 already established for
 * `media-worker/yt-errors.mjs`: the only part of `getn8n.mjs` worth testing is
 * this one, and `getn8n.mjs` cannot be imported by a test because its first line
 * is `import pg from 'pg'` — a dependency the repository root does not install.
 * Splitting the pure half out is what makes `SEC-12` provable instead of merely
 * asserted.
 *
 * ## The two formats
 *
 *   v1.<iv>.<tag>.<data>          — legacy; the key is IMPLICIT
 *   v2.<keyId>.<iv>.<tag>.<data>  — current; the key is NAMED
 *
 * `keyId` is the first 8 hex characters of the key's SHA-256 — a public label,
 * not a secret; 4 bytes of a digest say nothing usable about a 32-byte key. It
 * exists so two keys can coexist during a rotation and every row states which
 * one opens it. This must stay byte-compatible with
 * `app/src/lib/crypto/encryption.ts`, which is the writer.
 */

import crypto from 'node:crypto'

const ALGORITHM = 'aes-256-gcm'
const IV_BYTES = 12

/**
 * Pinned rather than left to default (SEC-28). `createDecipheriv` without an
 * expected tag length accepts a SHORTER tag, and a short tag is materially
 * easier to forge. Our sealer always emits the full 16.
 */
const AUTH_TAG_BYTES = 16

const b64 = (s) => Buffer.from(s, 'base64url')
const toB64 = (b) => b.toString('base64url')

/** Public, non-secret label for a key. Must match `keyFingerprint` in encryption.ts. */
export const keyFingerprint = (key) =>
  crypto.createHash('sha256').update(key).digest('hex').slice(0, 8)

function open(key, iv, tag, data) {
  const d = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES })
  d.setAuthTag(tag)
  return Buffer.concat([d.update(data), d.final()]).toString('utf8')
}

/** Seal in the current (v2) format. Present so tests can prove a real round-trip. */
export function sealV2(key, plaintext) {
  const iv = crypto.randomBytes(IV_BYTES)
  const c = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES })
  const data = Buffer.concat([c.update(plaintext, 'utf8'), c.final()])
  return ['v2', keyFingerprint(key), toB64(iv), toB64(c.getAuthTag()), toB64(data)].join('.')
}

/** Seal in the legacy (v1) format, so the legacy branch is tested against real bytes. */
export function sealV1(key, plaintext) {
  const iv = crypto.randomBytes(IV_BYTES)
  const c = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES })
  const data = Buffer.concat([c.update(plaintext, 'utf8'), c.final()])
  return ['v1', toB64(iv), toB64(c.getAuthTag()), toB64(data)].join('.')
}

/**
 * Decrypt a `v1` or `v2` envelope.
 *
 * @param {string} payload ciphertext exactly as stored
 * @param {Buffer[]} keys keys permitted to decrypt, active first
 * @returns {string} plaintext
 * @throws {Error} naming the version it saw, when the envelope is not recognised
 */
export function decryptEnvelope(payload, keys) {
  if (!Array.isArray(keys) || keys.length === 0) throw new Error('No decryption keys supplied.')
  const parts = String(payload).split('.')
  const version = parts[0]

  if (version === 'v2') {
    const [, keyId, iv, tag, data] = parts
    if (!keyId || !iv || !tag || !data) {
      throw new Error(`Malformed v2 ciphertext: expected 5 parts, got ${parts.length}.`)
    }
    const key = keys.find((k) => keyFingerprint(k) === keyId)
    if (!key) {
      /* Naming the id is safe and it is the only way to tell "the wrong key is
         configured" apart from "this data is corrupt" while standing in front of
         a deploy that has stopped decrypting. */
      throw new Error(
        `No configured key matches ciphertext key id ${keyId}. ` +
          'Set ENC_KEY_PREVIOUS to the retiring key.',
      )
    }
    return open(key, b64(iv), b64(tag), b64(data))
  }

  if (version === 'v1') {
    const [, iv, tag, data] = parts
    if (!iv || !tag || !data) {
      throw new Error(`Malformed v1 ciphertext: expected 4 parts, got ${parts.length}.`)
    }
    /* v1 does not record which key sealed it, so each candidate is tried. A wrong
       key fails the GCM tag check — it cannot return plausible garbage. */
    let lastError
    for (const key of keys) {
      try {
        return open(key, b64(iv), b64(tag), b64(data))
      } catch (e) {
        lastError = e
      }
    }
    throw new Error(`v1 ciphertext did not open with any configured key: ${lastError?.message}`)
  }

  /* Deliberately NOT falling through to a v1 attempt. Guessing reports an
     authentication failure for what is really a format problem, and that
     mistranslation is the whole defect being removed (SEC-12). */
  throw new Error(
    `Unrecognised ciphertext envelope "${version}". Known versions: v1, v2. ` +
      'Refusing to guess.',
  )
}

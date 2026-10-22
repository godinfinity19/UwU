import crypto from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { decryptSecret, encryptSecret, isSealedWithActiveKey, keyFingerprint } from './encryption'

/**
 * The checklist these cover is ISSUES.md §7 item 3, written before any of this
 * existed: v1 is read, v2 is read, a wrong key THROWS rather than returning
 * garbage, and a short tag is REFUSED (SEC-28).
 */

const ACTIVE = crypto.randomBytes(32)
const PREVIOUS = crypto.randomBytes(32)
const STRANGER = crypto.randomBytes(32)

const b64 = (b: Buffer): string => b.toString('base64url')

/** Seal the way the legacy writer did — four parts, no key id. */
function sealV1(key: Buffer, plaintext: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return ['v1', b64(iv), b64(cipher.getAuthTag()), b64(data)].join('.')
}

/** Seal with a deliberately truncated tag — what a forgery attempt looks like. */
function sealWithShortTag(key: Buffer, plaintext: string, tagBytes: number): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: tagBytes })
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return ['v2', keyFingerprint(key), b64(iv), b64(cipher.getAuthTag()), b64(data)].join('.')
}

beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', ACTIVE.toString('base64'))
  vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('encryptSecret / decryptSecret', () => {
  it('round-trips through the v2 envelope and names the active key', () => {
    const sealed = encryptSecret('tok_live_example')
    expect(sealed.split('.')).toHaveLength(5)
    expect(sealed.startsWith(`v2.${keyFingerprint(ACTIVE)}.`)).toBe(true)
    expect(decryptSecret(sealed)).toBe('tok_live_example')
    expect(isSealedWithActiveKey(sealed)).toBe(true)
  })

  it('still reads a v1 envelope, and reports it as not sealed with the active key', () => {
    const legacy = sealV1(ACTIVE, 'legacy-value')
    expect(decryptSecret(legacy)).toBe('legacy-value')
    expect(isSealedWithActiveKey(legacy)).toBe(false)
  })

  it('reads a row sealed by the previous key during a rotation', () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', PREVIOUS.toString('base64'))
    const sealedByOldKey = encryptSecret('from-before')
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', ACTIVE.toString('base64'))
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', PREVIOUS.toString('base64'))
    expect(decryptSecret(sealedByOldKey)).toBe('from-before')
    expect(isSealedWithActiveKey(sealedByOldKey)).toBe(false)
  })

  it('throws, naming the key id, when no configured key matches a v2 row', () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', STRANGER.toString('base64'))
    const foreign = encryptSecret('sealed-elsewhere')
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', ACTIVE.toString('base64'))
    expect(() => decryptSecret(foreign)).toThrow(keyFingerprint(STRANGER))
  })

  it('throws instead of returning garbage when a v1 row was sealed by an unknown key', () => {
    expect(() => decryptSecret(sealV1(STRANGER, 'x'))).toThrow(/No configured key/)
  })

  it('throws on tampered ciphertext', () => {
    const sealed = encryptSecret('intact')
    const parts = sealed.split('.')
    const data = Buffer.from(parts[4] ?? '', 'base64url')
    data[0] = (data[0] ?? 0) ^ 0xff
    parts[4] = b64(data)
    expect(() => decryptSecret(parts.join('.'))).toThrow()
  })

  it.each([
    ['v2.abcd1234.only', 'v2 with missing parts'],
    ['v1.only.two', 'v1 with missing parts'],
    ['v3.a.b.c.d', 'an unknown version'],
    ['', 'an empty string'],
  ])('rejects %s (%s)', (payload) => {
    expect(() => decryptSecret(payload)).toThrow(/Invalid ciphertext format/)
  })
})

describe('SEC-28 — the auth tag must be the full 16 bytes', () => {
  it.each([4, 8, 12, 15])('refuses a %i-byte tag even when it would otherwise verify', (tagBytes) => {
    const shortTagged = sealWithShortTag(ACTIVE, 'forgeable', tagBytes)
    expect(() => decryptSecret(shortTagged)).toThrow(/auth tag is \d+ bytes, expected 16/)
  })

  it('refuses a 16-byte tag that has been truncated in transit', () => {
    const sealed = encryptSecret('intact')
    const parts = sealed.split('.')
    parts[3] = b64(Buffer.from(parts[3] ?? '', 'base64url').subarray(0, 12))
    expect(() => decryptSecret(parts.join('.'))).toThrow(/auth tag is 12 bytes, expected 16/)
  })
})

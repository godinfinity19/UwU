/**
 * SEC-12 is "the first key rotation breaks deployment silently". That is a claim
 * about behaviour, so it gets a test rather than a paragraph.
 *
 * Every case below seals real bytes with a real key and opens them again — no
 * fixtures pasted from somewhere, because a hard-coded ciphertext would stop
 * testing the sealer the moment the sealer changed.
 *
 * Run: node --test n8n/workflows/envelope.test.mjs   (or `npm test`)
 */

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'

import { decryptEnvelope, keyFingerprint, sealV1, sealV2 } from './envelope.mjs'

const KEY_A = crypto.randomBytes(32)
const KEY_B = crypto.randomBytes(32)
const KEY_C = crypto.randomBytes(32)
/* Deliberately not shaped like a credential. The first version of this line read
   `n8n_api_key_<base64-ish blob>` and the pre-commit gitleaks hook blocked the
   commit — correctly, because nothing about it said "test". A fixture that looks
   like a key trains people to wave the secret gate through, which is the one
   gate whose false negatives cannot be undone by a later fix. */
const SECRET = 'the-quick-brown-fox-jumps-over-the-lazy-dog'

test('v2 round-trips with the active key', () => {
  assert.equal(decryptEnvelope(sealV2(KEY_A, SECRET), [KEY_A]), SECRET)
})

test('v2 opens with the PREVIOUS key during a rotation', () => {
  // The exact situation the rotation runbook creates: rows still sealed by the
  // retiring key while the new one is already active.
  assert.equal(decryptEnvelope(sealV2(KEY_B, SECRET), [KEY_A, KEY_B]), SECRET)
})

test('v2 with an unknown key id throws NAMING the id', () => {
  const sealed = sealV2(KEY_C, SECRET)
  assert.throws(
    () => decryptEnvelope(sealed, [KEY_A, KEY_B]),
    (e) => e.message.includes(keyFingerprint(KEY_C)) && /ENC_KEY_PREVIOUS/.test(e.message),
    'the id must appear, or "wrong key" and "corrupt data" are indistinguishable',
  )
})

test('v1 round-trips with the active key', () => {
  assert.equal(decryptEnvelope(sealV1(KEY_A, SECRET), [KEY_A]), SECRET)
})

test('v1 falls back to the previous key, since v1 names no key', () => {
  assert.equal(decryptEnvelope(sealV1(KEY_B, SECRET), [KEY_A, KEY_B]), SECRET)
})

test('v1 sealed by an unconfigured key throws rather than returning garbage', () => {
  const sealed = sealV1(KEY_C, SECRET)
  assert.throws(() => decryptEnvelope(sealed, [KEY_A]), /did not open with any configured key/)
})

test('THE REGRESSION: a v2 envelope is not parsed as v1', () => {
  // The original getn8n.mjs destructured 4 parts unconditionally. Handed a v2
  // row it bound keyId as the IV and failed inside the cipher with an
  // authentication error — a format problem reported as a key problem, at the
  // exact moment an operator is verifying a rotation.
  const sealed = sealV2(KEY_A, SECRET)
  assert.equal(sealed.split('.').length, 5)
  assert.equal(decryptEnvelope(sealed, [KEY_A]), SECRET)
})

test('an unrecognised envelope throws naming the version it saw', () => {
  assert.throws(
    () => decryptEnvelope('v3.aa.bb.cc.dd', [KEY_A]),
    (e) => e.message.includes('"v3"') && /Refusing to guess/.test(e.message),
  )
})

test('a malformed v2 envelope reports the part count', () => {
  assert.throws(() => decryptEnvelope('v2.deadbeef.aa.bb', [KEY_A]), /expected 5 parts, got 4/)
})

test('a malformed v1 envelope reports the part count', () => {
  assert.throws(() => decryptEnvelope('v1.aa.bb', [KEY_A]), /expected 4 parts, got 3/)
})

test('tampered ciphertext fails the authentication tag', () => {
  const parts = sealV2(KEY_A, SECRET).split('.')
  const data = Buffer.from(parts[4], 'base64url')
  data[0] ^= 0xff
  parts[4] = data.toString('base64url')
  assert.throws(() => decryptEnvelope(parts.join('.'), [KEY_A]))
})

test('no decryption keys is an error, not a silent empty result', () => {
  assert.throws(() => decryptEnvelope(sealV2(KEY_A, SECRET), []), /No decryption keys/)
})

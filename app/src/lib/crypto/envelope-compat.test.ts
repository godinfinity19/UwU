import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { decryptSecret, encryptSecret } from './encryption'

/**
 * Two implementations write and read the same envelope: this module (the app,
 * the writer of record) and `n8n/workflows/envelope.mjs` (the operator scripts
 * and the seeders). Nothing but this test holds them byte-compatible — a drift in
 * either would surface as "authentication failed" on a live row, long after the
 * commit that caused it.
 */

type Envelope = {
  sealV1: (key: Buffer, plaintext: string) => string
  sealV2: (key: Buffer, plaintext: string) => string
  decryptEnvelope: (payload: string, keys: Buffer[]) => string
}

const ENVELOPE_PATH = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../../../n8n/workflows/envelope.mjs',
)

async function loadEnvelope(): Promise<Envelope> {
  const mod: unknown = await import(/* @vite-ignore */ pathToFileURL(ENVELOPE_PATH).href)
  const isFn = (v: unknown): v is (...args: never[]) => unknown => typeof v === 'function'
  if (
    typeof mod !== 'object' ||
    mod === null ||
    !isFn((mod as Record<string, unknown>).sealV1) ||
    !isFn((mod as Record<string, unknown>).sealV2) ||
    !isFn((mod as Record<string, unknown>).decryptEnvelope)
  ) {
    throw new Error(`envelope.mjs does not export sealV1/sealV2/decryptEnvelope (${ENVELOPE_PATH})`)
  }
  return mod as Envelope
}

const KEY = crypto.randomBytes(32)

beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY.toString('base64'))
  vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('app ⇄ envelope.mjs compatibility', () => {
  it('the app reads what the scripts seal (v2 and v1)', async () => {
    const env = await loadEnvelope()
    expect(decryptSecret(env.sealV2(KEY, 'seeded-by-script'))).toBe('seeded-by-script')
    expect(decryptSecret(env.sealV1(KEY, 'legacy-seed'))).toBe('legacy-seed')
  })

  it('the scripts read what the app seals', async () => {
    const env = await loadEnvelope()
    expect(env.decryptEnvelope(encryptSecret('sealed-by-app'), [KEY])).toBe('sealed-by-app')
  })

  it('both sides agree on the key fingerprint in the v2 header', async () => {
    const env = await loadEnvelope()
    const fromApp = encryptSecret('x').split('.')[1]
    const fromScript = env.sealV2(KEY, 'x').split('.')[1]
    expect(fromApp).toBe(fromScript)
  })
})

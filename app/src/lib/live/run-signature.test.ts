import { createHmac } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { isFreshRunTimestamp, RUN_EVENT_TOLERANCE_SECONDS, signRunEvent, verifyRunSignature } from './run-signature'

/**
 * How a workflow we install signs a run event: a plain HMAC-SHA256 of
 * `<timestamp>.<body>` in hex, what n8n's Crypto node and Make's `sha256()`
 * make, accepted only inside five minutes of our clock.
 */

const SECRET = 'connection-webhook-secret'
const BODY = '{"runId":"r-1","workflowId":"wf-1","status":"succeeded","startedAt":"2026-10-26T12:00:00Z"}'
const NOW = Date.UTC(2026, 9, 26, 12, 0, 30)
const TS = Math.floor(NOW / 1000)

describe('run event signatures', () => {
  it('are the standard HMAC-SHA256 of "<timestamp>.<body>" in hex, so any HTTP tool can make one', async () => {
    const standard = createHmac('sha256', SECRET).update(`${TS}.${BODY}`).digest('hex')

    await expect(signRunEvent(SECRET, TS, BODY)).resolves.toBe(`v1=${standard}`)
  })

  it('verify for the secret, the time and the body they were made over', async () => {
    const signature = await signRunEvent(SECRET, TS, BODY)

    await expect(verifyRunSignature(SECRET, String(TS), signature, BODY, NOW)).resolves.toBe('valid')
    await expect(verifyRunSignature(SECRET, String(TS), signature.toUpperCase().replace('V1=', 'v1='), BODY, NOW)).resolves.toBe('valid')
  })

  it('refuse another secret, another body, another time or no signature', async () => {
    const signature = await signRunEvent(SECRET, TS, BODY)

    await expect(verifyRunSignature('another-secret', String(TS), signature, BODY, NOW)).resolves.toBe('invalid')
    await expect(verifyRunSignature(SECRET, String(TS), signature, BODY.replace('succeeded', 'failed'), NOW)).resolves.toBe('invalid')
    await expect(verifyRunSignature(SECRET, String(TS - 1), signature, BODY, NOW)).resolves.toBe('invalid')
    await expect(verifyRunSignature(SECRET, String(TS), null, BODY, NOW)).resolves.toBe('invalid')
    await expect(verifyRunSignature(SECRET, 'soon', signature, BODY, NOW)).resolves.toBe('invalid')
  })

  it('refuse an event older or newer than five minutes, however well signed', async () => {
    const old = TS - RUN_EVENT_TOLERANCE_SECONDS - 1
    const ahead = TS + RUN_EVENT_TOLERANCE_SECONDS + 1

    await expect(verifyRunSignature(SECRET, String(old), await signRunEvent(SECRET, old, BODY), BODY, NOW)).resolves.toBe('stale')
    await expect(verifyRunSignature(SECRET, String(ahead), await signRunEvent(SECRET, ahead, BODY), BODY, NOW)).resolves.toBe('stale')
  })

  it('tell a fresh timestamp from a stale or malformed one before any key is read', () => {
    expect(isFreshRunTimestamp(String(TS), NOW)).toBe(true)
    expect(isFreshRunTimestamp(String(TS - RUN_EVENT_TOLERANCE_SECONDS - 1), NOW)).toBe(false)
    expect(isFreshRunTimestamp('1e9', NOW)).toBe(false)
    expect(isFreshRunTimestamp(null, NOW)).toBe(false)
  })
})

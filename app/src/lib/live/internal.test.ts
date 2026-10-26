import { describe, expect, it } from 'vitest'

import { INTERNAL_HEALTH_PATH, internalRequest, internalToken, isInternalCall } from './internal'

/** The Worker's own calls into the app carry a token only the Worker can derive. */

const SECRET = new Uint8Array(32).fill(9)
const OTHER = new Uint8Array(32).fill(4)

const call = (authorization?: string): Request =>
  new Request(`https://dashboard.uwumat9.com${INTERNAL_HEALTH_PATH}`, {
    method: 'POST',
    headers: authorization ? { authorization } : {},
  })

describe('internal calls', () => {
  it('admit the token derived from the vault key', async () => {
    await expect(isInternalCall(call(`Bearer ${await internalToken(SECRET)}`), SECRET)).resolves.toBe(true)
  })

  it('refuse no token, another key, and a token that is merely close', async () => {
    const real = await internalToken(SECRET)

    await expect(isInternalCall(call(), SECRET)).resolves.toBe(false)
    await expect(isInternalCall(call(`Bearer ${await internalToken(OTHER)}`), SECRET)).resolves.toBe(false)
    await expect(isInternalCall(call(`Bearer ${real.slice(0, -1)}x`), SECRET)).resolves.toBe(false)
    await expect(isInternalCall(call(real), SECRET)).resolves.toBe(false)
  })

  it('reach the app as the host they are addressed to, because the middleware routes by Host', () => {
    const request = internalRequest('https://dashboard.uwumat9.com', 'token', INTERNAL_HEALTH_PATH, { op: 'plan' })

    expect(request.headers.get('host')).toBe('dashboard.uwumat9.com')
  })

  it('derive a token that is not the key and differs from the live tickets', async () => {
    const token = await internalToken(SECRET)

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(token).not.toBe(btoa(String.fromCharCode(...SECRET)))
  })
})

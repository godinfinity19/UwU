import { describe, expect, it } from 'vitest'

import { readLiveConfig, requireVaultKey } from './worker-config'

/** What the Worker's entry reads from its bindings before it admits a live socket. */

const KEY = new Uint8Array(32).map((_, i) => i * 7)
const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
const REQUEST = 'https://dashboard.uwumat9.com/api/live/socket?ticket=x'

describe('readLiveConfig', () => {
  it('reads the vault key and allows only the dashboard as the page', () => {
    const config = readLiveConfig({ TOKEN_ENCRYPTION_KEY: base64(KEY), DASHBOARD_URL: 'https://dashboard.uwumat9.com/' }, REQUEST)

    expect(config?.secret).toEqual(KEY)
    expect(config?.allowedOrigin).toBe('https://dashboard.uwumat9.com')
  })

  it("falls back to the request's own origin on one host (localhost, wrangler dev)", () => {
    const config = readLiveConfig({ TOKEN_ENCRYPTION_KEY: base64(KEY), DASHBOARD_URL: '' }, 'http://localhost:8787/api/live/socket')

    expect(config?.allowedOrigin).toBe('http://localhost:8787')
  })

  it('accepts a key written in URL-safe base64 or with a trailing newline', () => {
    const urlSafe = base64(KEY).replace(/\+/g, '-').replace(/\//g, '_')

    expect(readLiveConfig({ TOKEN_ENCRYPTION_KEY: `${urlSafe}\n` }, REQUEST)?.secret).toEqual(KEY)
  })

  it('refuses a missing, short or malformed key', () => {
    for (const key of [undefined, '', base64(new Uint8Array(16)), 'not base64 at all!', 42]) {
      expect(readLiveConfig({ TOKEN_ENCRYPTION_KEY: key }, REQUEST)).toBeNull()
    }
  })
})

describe('requireVaultKey', () => {
  it('hands over the vault key', () => {
    expect(requireVaultKey({ TOKEN_ENCRYPTION_KEY: base64(KEY) })).toEqual(KEY)
  })

  it('stops the minute and the queue without one, saying which secret, so the error tracker is told', () => {
    for (const env of [{}, { TOKEN_ENCRYPTION_KEY: base64(new Uint8Array(16)) }]) {
      expect(() => requireVaultKey(env)).toThrow(/TOKEN_ENCRYPTION_KEY is missing or malformed/)
    }
  })
})

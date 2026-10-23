import { describe, expect, it } from 'vitest'

import { contentSecurityPolicy, createNonce } from './csp'

/** Next's own reader (next/dist/server/app-render/get-script-nonce-from-header.js). */
const NEXT_NONCE_SOURCE = /^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/

const directive = (policy: string, name: string): string[] =>
  policy
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .find(([head]) => head === name)
    ?.slice(1) ?? []

describe('createNonce', () => {
  it('is 128 random bits in a shape Next accepts, new every time', () => {
    const nonces = new Set(Array.from({ length: 64 }, createNonce))
    expect(nonces.size).toBe(64)
    for (const nonce of nonces) {
      expect(`'nonce-${nonce}'`).toMatch(NEXT_NONCE_SOURCE)
      expect(atob(nonce)).toHaveLength(16)
    }
  })
})

describe('contentSecurityPolicy', () => {
  const production = contentSecurityPolicy({ nonce: 'abc123==', isDev: false })

  it('runs a script only with this request’s nonce, or loaded by one that has it', () => {
    const scripts = directive(production, 'script-src')
    expect(scripts).toContain("'nonce-abc123=='")
    expect(scripts).toContain("'strict-dynamic'")
    expect(scripts).not.toContain("'unsafe-inline'")
    expect(scripts).not.toContain("'unsafe-eval'")
  })

  it('hands Next the nonce it will stamp on its own scripts', () => {
    const source = directive(production, 'script-src').find((part) => NEXT_NONCE_SOURCE.test(part))
    expect(source?.match(NEXT_NONCE_SOURCE)?.[1]).toBe('abc123==')
  })

  it('keeps inline styles, which motion writes as attributes, and no nonce there', () => {
    expect(directive(production, 'style-src')).toEqual(["'self'", "'unsafe-inline'"])
  })

  it('keeps the rest of the hardening', () => {
    expect(directive(production, 'frame-ancestors')).toEqual(["'none'"])
    expect(directive(production, 'object-src')).toEqual(["'none'"])
    expect(directive(production, 'base-uri')).toEqual(["'self'"])
    expect(directive(production, 'connect-src')).toEqual(["'self'"])
    expect(production.split(';').map((part) => part.trim())).toContain('upgrade-insecure-requests')
  })

  it('lets development evaluate strings and stay on http', () => {
    const development = contentSecurityPolicy({ nonce: 'abc123==', isDev: true })
    expect(directive(development, 'script-src')).toContain("'unsafe-eval'")
    expect(development).not.toContain('upgrade-insecure-requests')
  })
})

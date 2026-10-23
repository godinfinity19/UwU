import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'

import { continueWith } from './forward'

/**
 * What the page will read is what Next passes on as `x-middleware-request-*`.
 * The real Worker was checked separately (wrangler dev: every script carried the
 * request's nonce); this pins the two properties the middleware relies on.
 */
const forwardedTo = (response: Response, name: string): string | null => response.headers.get(`x-middleware-request-${name}`)

describe('continueWith', () => {
  it('adds the forwarded headers to what the page reads, keeping the request’s own', () => {
    const request = new NextRequest('https://uwumat9.com/about', { headers: { 'accept-language': 'ar' } })
    const response = continueWith(request, { 'x-nonce': 'abc123==', 'content-security-policy': "script-src 'nonce-abc123=='" })
    expect(forwardedTo(response, 'x-nonce')).toBe('abc123==')
    expect(forwardedTo(response, 'content-security-policy')).toBe("script-src 'nonce-abc123=='")
    expect(forwardedTo(response, 'accept-language')).toBe('ar')
  })

  it('carries a cookie set on the request after it arrived — the refreshed session', () => {
    const request = new NextRequest('https://dashboard.uwumat9.com/overview', { headers: { cookie: 'sb-token=old' } })
    request.cookies.set('sb-token', 'refreshed')
    const response = continueWith(request, { 'x-nonce': 'n' })
    expect(forwardedTo(response, 'cookie')).toContain('sb-token=refreshed')
    expect(forwardedTo(response, 'cookie')).not.toContain('old')
  })

  it('lets a forwarded header win over one the visitor sent', () => {
    const request = new NextRequest('https://uwumat9.com/', { headers: { 'x-nonce': 'chosen-by-the-visitor' } })
    expect(forwardedTo(continueWith(request, { 'x-nonce': 'ours' }), 'x-nonce')).toBe('ours')
  })
})

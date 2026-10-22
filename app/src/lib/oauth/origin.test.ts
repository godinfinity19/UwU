import { describe, expect, it } from 'vitest'

import { originMatchesRequest, requestPublicHost, resolveOAuthOrigin } from './origin'

const PROD = { dashboardUrl: 'https://dashboard.uwumat9.com', appUrl: 'https://uwumat9.com' }

function req(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { headers })
}

describe('resolveOAuthOrigin', () => {
  it('prefers the dashboard host — the one the platforms have registered (BUG-3)', () => {
    const r = req('https://dashboard.uwumat9.com/api/connections/youtube/oauth/start')
    expect(resolveOAuthOrigin(r, PROD)).toBe('https://dashboard.uwumat9.com')
  })

  it('never picks APP_URL while DASHBOARD_URL is set, whatever the request says', () => {
    const r = req('https://uwumat9.com/api/connections/tiktok/oauth/start', { host: 'uwumat9.com' })
    expect(resolveOAuthOrigin(r, PROD)).toBe('https://dashboard.uwumat9.com')
  })

  it('falls back to APP_URL for a single-host deployment', () => {
    const r = req('http://0.0.0.0:3000/x', { host: '0.0.0.0:3000' })
    expect(resolveOAuthOrigin(r, { appUrl: 'https://one-host.example/' })).toBe('https://one-host.example')
  })

  it('uses the forwarded host and proto when nothing is configured (local dev behind a tunnel)', () => {
    const r = req('http://localhost:3000/x', {
      host: 'localhost:3000',
      'x-forwarded-host': 'abc.trycloudflare.com',
      'x-forwarded-proto': 'https',
    })
    expect(resolveOAuthOrigin(r, {})).toBe('https://abc.trycloudflare.com')
  })

  it("uses the request's own origin as the last resort", () => {
    expect(resolveOAuthOrigin(req('http://localhost:3000/x'), {})).toBe('http://localhost:3000')
  })

  it('treats blank env values as unset', () => {
    expect(resolveOAuthOrigin(req('http://localhost:3000/x'), { dashboardUrl: '  ', appUrl: '' })).toBe(
      'http://localhost:3000',
    )
  })
})

describe('originMatchesRequest', () => {
  it('passes when the flow starts on the host the callback will land on', () => {
    const r = req('https://dashboard.uwumat9.com/api/connections/youtube/oauth/start')
    expect(originMatchesRequest('https://dashboard.uwumat9.com', r)).toBe(true)
  })

  it('fails when the cookies would be set on one host and read on another', () => {
    const r = req('https://uwumat9.com/api/connections/youtube/oauth/start', { host: 'uwumat9.com' })
    expect(originMatchesRequest('https://dashboard.uwumat9.com', r)).toBe(false)
  })

  it('compares hosts case-insensitively and reads the first forwarded host only', () => {
    const r = req('http://internal:3000/x', { 'x-forwarded-host': 'Dashboard.UwUMat9.com, proxy.internal' })
    expect(requestPublicHost(r)).toBe('dashboard.uwumat9.com')
    expect(originMatchesRequest('https://dashboard.uwumat9.com', r)).toBe(true)
  })

  it('returns false for an unparsable origin instead of throwing', () => {
    expect(originMatchesRequest('not a url', req('https://dashboard.uwumat9.com/x'))).toBe(false)
  })
})

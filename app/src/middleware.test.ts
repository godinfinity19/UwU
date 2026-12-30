import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { middleware } from './middleware'
import { SESSION_COOKIE_NAME } from '@/lib/supabase/session-cookie'

/**
 * The middleware on the hosts the two environments answer on (ADR-101): what
 * reaches the page or the redirect, and whether search engines are told to
 * stay out. No database is configured here, so no request leaves the test.
 */

const PRODUCTION = { APP_URL: 'https://uwumat9.com', DASHBOARD_URL: 'https://dashboard.uwumat9.com', COOKIE_DOMAIN: '.uwumat9.com' }
const ONE_HOST = { APP_URL: '', DASHBOARD_URL: '', COOKIE_DOMAIN: '' }
const DEVELOPMENT_HOST = 'uwumat9-app-dev.example.workers.dev'

function deployedAs(vars: Record<string, string>): void {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value)
}

/** A request as the Worker receives it: the address, and the Host header that names it. */
function request(url: string, host = new URL(url).host): NextRequest {
  return new NextRequest(url, { headers: { host } })
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('a signed-in person’s page while Auth says nothing', () => {
  /** The cookie `@supabase/ssr` keeps a session in: its JSON in base64url, under the name both databases share. */
  const signedIn = (expiresAt: number): string => {
    const session = { access_token: 'header.payload.signature', refresh_token: 'refresh-1', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, user: { id: 'u-1' } }
    return `${SESSION_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`
  }

  it.each([
    ['whose session is good', 3600],
    ['whose session is to be renewed first', -3600],
  ])('is not held for longer than 5 seconds: %s', async (_, secondsLeft) => {
    deployedAs(ONE_HOST)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
    vi.useFakeTimers()
    const asked = vi.fn(() => new Promise<Response>(() => undefined))
    vi.stubGlobal('fetch', asked)
    const started = Date.now()
    const url = `https://${DEVELOPMENT_HOST}/overview`
    const page = new NextRequest(url, { headers: { host: DEVELOPMENT_HOST, cookie: signedIn(started / 1000 + secondsLeft) } })
    const passed = middleware(page).then((response) => ({ response, waitedMs: Date.now() - started }))
    await vi.runAllTimersAsync()
    const { response, waitedMs } = await passed
    expect(asked).toHaveBeenCalledOnce()
    expect(waitedMs).toBe(5_000)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })
})

describe('the development environment, one host', () => {
  beforeEach(() => deployedAs(ONE_HOST))

  it('serves the site and the sign-in pages itself, and tells search engines to stay out of both', async () => {
    for (const path of ['/', '/pricing', '/login', '/signup', '/overview']) {
      const response = await middleware(request(`https://${DEVELOPMENT_HOST}${path}`))
      expect(response.headers.get('location'), path).toBeNull()
      expect(response.headers.get('x-robots-tag'), path).toBe('noindex, nofollow')
    }
  })
})

describe('production, two hosts', () => {
  beforeEach(() => deployedAs(PRODUCTION))

  it('leaves the site open to search engines', async () => {
    for (const path of ['/', '/pricing']) {
      const response = await middleware(request(`https://uwumat9.com${path}`))
      expect(response.headers.get('location'), path).toBeNull()
      expect(response.headers.get('x-robots-tag'), path).toBeNull()
    }
  })

  it('leaves the site open when its Host header carries a port or a trailing dot', async () => {
    for (const host of ['uwumat9.com:443', 'uwumat9.com.']) {
      const response = await middleware(request('https://uwumat9.com/', host))
      expect(response.headers.get('x-robots-tag'), host).toBeNull()
    }
  })

  it('sends a sign-in path asked of the site to the dashboard', async () => {
    const response = await middleware(request('https://uwumat9.com/signup'))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://dashboard.uwumat9.com/signup')
  })

  it('keeps the dashboard out of search engines', async () => {
    const response = await middleware(request('https://dashboard.uwumat9.com/login'))
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('sends what a session opens to the dashboard: a sign-in link, an invitation, a sign-out', async () => {
    for (const path of ['/auth/callback?code=c&next=%2Finvite%2Fabc', '/invite/abc', '/api/auth/signout']) {
      const response = await middleware(request(`https://uwumat9.com${path}`))
      expect(response.status, path).toBe(302)
      expect(response.headers.get('location'), path).toBe(`https://dashboard.uwumat9.com${path}`)
    }
  })

  it('answers those three itself on the dashboard', async () => {
    for (const path of ['/auth/callback?code=c', '/invite/abc', '/api/auth/signout']) {
      const response = await middleware(request(`https://dashboard.uwumat9.com${path}`))
      expect(response.headers.get('location'), path).toBeNull()
    }
  })

  it('sends www to the site itself', async () => {
    const response = await middleware(request('https://www.uwumat9.com/pricing'))
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('https://uwumat9.com/pricing')
  })

  it("lets Google's sign-in come back to a signed-out visitor on either host, never redirected (INF-30)", async () => {
    for (const origin of ['https://dashboard.uwumat9.com', 'https://uwumat9.com']) {
      const response = await middleware(request(`${origin}/auth/google/callback?state=s&code=c`))
      expect(response.headers.get('location'), origin).toBeNull()
    }
  })
})

describe('a session on the site’s own host', () => {
  it('is neither read nor renewed there: it belongs to the dashboard', async () => {
    deployedAs(PRODUCTION)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
    const asked = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', asked)
    for (const path of ['/', '/pricing']) {
      const page = new NextRequest(`https://uwumat9.com${path}`, { headers: { host: 'uwumat9.com', cookie: `${SESSION_COOKIE_NAME}=base64-e30` } })
      const response = await middleware(page)
      expect(response.headers.getSetCookie(), path).toEqual([])
    }
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('the cookies this product once kept for the whole zone', () => {
  const RETIRED = ['sb-tzdrfyzlnicpwawgdtxv-auth-token', 'sb-tzdrfyzlnicpwawgdtxv-auth-token.0', 'sb-tzdrfyzlnicpwawgdtxv-auth-token.1', 'sb-tzdrfyzlnicpwawgdtxv-auth-token-code-verifier', 'rf_org']
  const KEPT = ['rf_locale_v2', 'sb-another-auth-token', 'rf_organisation', 'uwu_google_signin']
  const carrying = (url: string): NextRequest =>
    new NextRequest(url, { headers: { host: new URL(url).host, cookie: [...RETIRED, ...KEPT].map((name) => `${name}=v`).join('; ') } })

  it('leave the browser on its next visit, whichever host it asks and whatever is answered', async () => {
    deployedAs(PRODUCTION)
    for (const url of ['https://uwumat9.com/', 'https://uwumat9.com/login', 'https://dashboard.uwumat9.com/overview', 'https://dashboard.uwumat9.com/']) {
      const lines = (await middleware(carrying(url))).headers.getSetCookie()
      expect(lines.map((line) => line.split('=')[0]).sort(), url).toEqual([...RETIRED].sort())
      for (const line of lines) {
        expect(line, url).toMatch(/^[^=]+=;/)
        expect(line, url).toMatch(/Max-Age=0/)
        expect(line, url).toMatch(/Path=\/(?:;|$)/)
        expect(line, url).toMatch(/Domain=\.?uwumat9\.com/)
      }
    }
  })

  it('leave the one host they were kept on where there is no zone', async () => {
    deployedAs(ONE_HOST)
    const lines = (await middleware(carrying(`https://${DEVELOPMENT_HOST}/overview`))).headers.getSetCookie()
    expect(lines).toHaveLength(RETIRED.length)
    for (const line of lines) expect(line).not.toMatch(/Domain=/)
  })

  it('cost a browser without them no line', async () => {
    deployedAs(PRODUCTION)
    expect((await middleware(request('https://uwumat9.com/'))).headers.getSetCookie()).toEqual([])
  })
})

describe('while the data moves', () => {
  it('renews no session on any page it still serves: a renewed token would be written where the last copy no longer looks', async () => {
    deployedAs(PRODUCTION)
    vi.stubEnv('DATABASE_PHASE', 'moving')
    vi.stubEnv('OWN_DATABASE', JSON.stringify({ url: 'https://data.example.com', anonKey: 'a', serviceKey: 's', doorKey: 'd' }))
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
    const asked = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', asked)
    const stale = { access_token: 'h.p.s', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 1, user: { id: 'u' } }
    const cookie = `${SESSION_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify(stale)).toString('base64url')}`
    for (const url of ['https://uwumat9.com/', 'https://uwumat9.com/pricing', 'https://dashboard.uwumat9.com/api/health', 'https://dashboard.uwumat9.com/overview']) {
      const response = await middleware(new NextRequest(url, { headers: { host: new URL(url).host, cookie } }))
      expect(response.headers.get('set-cookie'), url).toBeNull()
    }
    expect(asked).not.toHaveBeenCalled()
  })
})

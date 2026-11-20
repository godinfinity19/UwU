import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Sign-out on the hosts the two environments answer on (ADR-101): the
 * session and active-organisation cookies are cleared where the browser
 * keeps them. On one host that is the host itself; in production it is the
 * zone the cookies were set for.
 */

const jar = vi.hoisted(() => ({ cookies: [] as { name: string; value: string }[], signOuts: 0 }))

vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => jar.cookies }) }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signOut: async () => {
        jar.signOuts += 1
        return { error: null }
      },
    },
  }),
}))

const { GET, POST } = await import('./route')
const { ORG_COOKIE } = await import('@/lib/org/active')

const DEVELOPMENT_HOST = 'uwumat9-app-dev.example.workers.dev'
const SESSION = 'sb-project-auth-token'

function deployedAs(vars: Record<string, string>): void {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value)
}

function request(url: string, method: 'GET' | 'POST', fetchSite?: string): NextRequest {
  const headers: Record<string, string> = { host: new URL(url).host }
  if (fetchSite) headers['sec-fetch-site'] = fetchSite
  return new NextRequest(url, { method, headers })
}

/** The Set-Cookie lines that clear `name`. */
function clearsOf(response: Response, name: string): string[] {
  return response.headers.getSetCookie().filter((line) => line.startsWith(`${name}=`))
}

beforeEach(() => {
  jar.signOuts = 0
  jar.cookies = [
    { name: SESSION, value: 'session' },
    { name: ORG_COOKIE, value: 'organisation' },
    { name: 'rf_locale_v2', value: 'ar' },
  ]
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('sign-out where one host serves both (the development environment)', () => {
  beforeEach(() => deployedAs({ APP_URL: '', DASHBOARD_URL: '', COOKIE_DOMAIN: '' }))

  it('clears the session and the organisation on the host itself, with no Domain the browser would refuse', async () => {
    const response = await POST(request(`https://${DEVELOPMENT_HOST}/api/auth/signout`, 'POST'))
    for (const name of [SESSION, ORG_COOKIE]) {
      const clears = clearsOf(response, name)
      expect(clears.length, name).toBeGreaterThan(0)
      for (const line of clears) {
        expect(line, name).toMatch(/Max-Age=0/i)
        expect(line, name).not.toMatch(/Domain=/i)
      }
    }
    expect(clearsOf(response, 'rf_locale_v2')).toEqual([])
    expect(await response.json()).toEqual({ ok: true, redirectTo: '/login' })
  })

  it('sends the browser to the sign-in page of the same host', async () => {
    const response = await GET(request(`https://${DEVELOPMENT_HOST}/api/auth/signout`, 'GET'))
    expect(response.headers.get('location')).toBe(`https://${DEVELOPMENT_HOST}/login`)
  })
})

describe('sign-out in production', () => {
  beforeEach(() => deployedAs({ APP_URL: 'https://uwumat9.com', DASHBOARD_URL: 'https://dashboard.uwumat9.com', COOKIE_DOMAIN: '.uwumat9.com' }))

  it('clears the session and the organisation for the whole zone', async () => {
    const response = await POST(request('https://dashboard.uwumat9.com/api/auth/signout', 'POST'))
    for (const name of [SESSION, ORG_COOKIE]) {
      const clears = clearsOf(response, name)
      expect(clears.some((line) => /Domain=\.?uwumat9\.com/i.test(line) && /Max-Age=0/i.test(line)), name).toBe(true)
    }
  })

  it('sends the browser to the dashboard to sign in', async () => {
    const response = await GET(request('https://uwumat9.com/api/auth/signout', 'GET'))
    expect(response.headers.get('location')).toBe('https://dashboard.uwumat9.com/login')
  })

  it('signs out from our own pages, on either host', async () => {
    for (const site of ['same-origin', 'same-site', 'none']) {
      const response = await GET(request('https://dashboard.uwumat9.com/api/auth/signout', 'GET', site))
      expect(response.headers.get('location'), site).toBe('https://dashboard.uwumat9.com/login')
      expect(clearsOf(response, SESSION).length, site).toBeGreaterThan(0)
    }
    expect(jar.signOuts).toBe(3)
  })

  it('signs nobody out when a link or a form on another site sends the browser here', async () => {
    const link = await GET(request('https://dashboard.uwumat9.com/api/auth/signout', 'GET', 'cross-site'))
    expect(link.headers.get('location')).toBe('https://dashboard.uwumat9.com/overview')
    expect(link.headers.getSetCookie()).toEqual([])
    const form = await POST(request('https://dashboard.uwumat9.com/api/auth/signout', 'POST', 'cross-site'))
    expect(form.status).toBe(403)
    expect(form.headers.getSetCookie()).toEqual([])
    expect(jar.signOuts).toBe(0)
  })
})

import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Sign-out on the hosts the two environments answer on (ADR-101): the
 * session, its parts and the active-organisation cookie are cleared where the
 * browser keeps them, on the one host they belong to.
 */

const auth = vi.hoisted(() => ({ signOuts: 0 }))

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signOut: async () => {
        auth.signOuts += 1
        return { error: null }
      },
    },
  }),
}))

const { GET, POST } = await import('./route')
const { ORG_COOKIE } = await import('@/lib/org/active')
const { SESSION_COOKIE_NAME } = await import('@/lib/supabase/session-cookie')

const DEVELOPMENT_HOST = 'uwumat9-app-dev.example.workers.dev'
/** Everything the auth library keeps under the session's name: a long value's parts and the sign-in link's verifier. */
const SESSION = [SESSION_COOKIE_NAME, `${SESSION_COOKIE_NAME}.0`, `${SESSION_COOKIE_NAME}.1`, `${SESSION_COOKIE_NAME}-code-verifier`]
/** What the browser sends: ours, and two that a sign-out leaves alone. */
const SENT = [...SESSION, ORG_COOKIE, `${SESSION_COOKIE_NAME}s`, 'rf_locale_v2']

function deployedAs(vars: Record<string, string>): void {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value)
}

function request(url: string, method: 'GET' | 'POST', fetchSite?: string): NextRequest {
  const headers: Record<string, string> = { host: new URL(url).host, cookie: SENT.map((name) => `${name}=value`).join('; ') }
  if (fetchSite) headers['sec-fetch-site'] = fetchSite
  return new NextRequest(url, { method, headers })
}

/** One line for each, as a browser takes it for a `__Host-` cookie: Secure, the whole path, no Domain. */
function expectCleared(response: Response): void {
  const lines = response.headers.getSetCookie()
  expect(lines.map((line) => line.split('=')[0]).sort()).toEqual([...SESSION, ORG_COOKIE].sort())
  for (const line of lines) {
    expect(line).toMatch(/^__Host-[^=]+=;/)
    expect(line).toMatch(/Expires=Thu, 01 Jan 1970/)
    expect(line).toMatch(/Path=\/(?:;|$)/i)
    expect(line).toMatch(/;\s*Secure/i)
    expect(line).not.toMatch(/Domain=/i)
  }
}

beforeEach(() => {
  auth.signOuts = 0
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('sign-out where one host serves both (the development environment)', () => {
  beforeEach(() => deployedAs({ APP_URL: '', DASHBOARD_URL: '', COOKIE_DOMAIN: '' }))

  it('clears the session and the organisation, and nothing else', async () => {
    const response = await POST(request(`https://${DEVELOPMENT_HOST}/api/auth/signout`, 'POST'))
    expectCleared(response)
    expect(await response.json()).toEqual({ ok: true, redirectTo: '/login' })
  })

  it('sends the browser to the sign-in page of the same host', async () => {
    const response = await GET(request(`https://${DEVELOPMENT_HOST}/api/auth/signout`, 'GET'))
    expect(response.headers.get('location')).toBe(`https://${DEVELOPMENT_HOST}/login`)
  })
})

describe('sign-out in production', () => {
  beforeEach(() => deployedAs({ APP_URL: 'https://uwumat9.com', DASHBOARD_URL: 'https://dashboard.uwumat9.com', COOKIE_DOMAIN: '.uwumat9.com' }))

  it('clears the same on the dashboard, which is the only host they are on', async () => {
    expectCleared(await POST(request('https://dashboard.uwumat9.com/api/auth/signout', 'POST')))
  })

  it('sends the browser to the dashboard to sign in', async () => {
    const response = await GET(request('https://uwumat9.com/api/auth/signout', 'GET'))
    expect(response.headers.get('location')).toBe('https://dashboard.uwumat9.com/login')
  })

  it('signs out from the dashboard’s own pages and from a typed address', async () => {
    for (const site of ['same-origin', 'none']) {
      const response = await GET(request('https://dashboard.uwumat9.com/api/auth/signout', 'GET', site))
      expect(response.headers.get('location'), site).toBe('https://dashboard.uwumat9.com/login')
      expectCleared(response)
    }
    expect(auth.signOuts).toBe(2)
  })

  it('signs nobody out when a page of any other origin sends the browser here', async () => {
    for (const site of ['same-site', 'cross-site']) {
      const link = await GET(request('https://dashboard.uwumat9.com/api/auth/signout', 'GET', site))
      expect(link.headers.get('location'), site).toBe('https://dashboard.uwumat9.com/overview')
      expect(link.headers.getSetCookie(), site).toEqual([])
      const form = await POST(request('https://dashboard.uwumat9.com/api/auth/signout', 'POST', site))
      expect(form.status, site).toBe(403)
      expect(form.headers.getSetCookie(), site).toEqual([])
    }
    expect(auth.signOuts).toBe(0)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import { serverLog } from '@/test/server-log'

import { GET, HEAD } from './route'

/**
 * A mail's link on our own database: the dashboard relays it to the sign-in service and takes nothing back but a code
 * for its own callback. What is pinned: the relay carries the door key and follows nothing, only our callback is ever
 * redirected to, and every other outcome is the sign-in page's ordinary notice.
 */

const DASHBOARD = 'https://dashboard.uwumat9.com'
const OWN = { url: 'https://data.example.com', anonKey: 'own-anon', serviceKey: 'own-service', doorKey: 'own-door' }
const FAILED = `${DASHBOARD}/login?error=auth_callback`
const TOKEN = 'the-token-of-a-mail'

const fetcher = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>()
const redirecting = (location: string, status = 303) => fetcher.mockResolvedValue(new Response(null, { status, headers: { location } }))

const link = (params: Record<string, string> = { token: TOKEN, type: 'signup', redirect_to: `${DASHBOARD}/auth/callback` }, address = '203.0.113.7') =>
  new Request(`${DASHBOARD}/auth/verify?${new URLSearchParams(params).toString()}`, { headers: { 'cf-connecting-ip': address } })

const went = async (request = link()) => (await GET(request)).headers.get('location')

beforeEach(() => {
  _clearRateLimits()
  fetcher.mockReset()
  vi.stubGlobal('fetch', fetcher)
  vi.stubEnv('DASHBOARD_URL', DASHBOARD)
  vi.stubEnv('DATABASE_PHASE', 'own')
  vi.stubEnv('OWN_DATABASE', JSON.stringify(OWN))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a mail’s link', () => {
  it('is relayed with its three parameters, the anon key and the door key, following nothing', async () => {
    redirecting(`${DASHBOARD}/auth/callback?code=c-1`)
    await went()
    const [address, init] = fetcher.mock.lastCall!
    const asked = new URL(address)
    expect(`${asked.origin}${asked.pathname}`).toBe(`${OWN.url}/auth/v1/verify`)
    expect(Object.fromEntries(asked.searchParams)).toEqual({ token: TOKEN, type: 'signup', redirect_to: `${DASHBOARD}/auth/callback` })
    const headers = new Headers(init?.headers)
    expect([headers.get('apikey'), headers.get('x-uwu-door'), init?.redirect]).toEqual([OWN.anonKey, OWN.doorKey, 'manual'])
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('sends the browser to our callback with the code and the landing page alone', async () => {
    redirecting(`${DASHBOARD}/auth/callback?next=%2Finvite%2Fabc&code=c-1&extra=1#tail`)
    const response = await GET(link())
    expect(response.headers.get('location')).toBe(`${DASHBOARD}/auth/callback?code=c-1&next=%2Finvite%2Fabc`)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it.each(['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'])('is relayed for a mail of type %s', async (type) => {
    redirecting(`${DASHBOARD}/auth/callback?code=c-1`)
    expect(await went(link({ token: TOKEN, type }))).toBe(`${DASHBOARD}/auth/callback?code=c-1`)
  })

  it.each([
    ['another site', 'https://evil.example/auth/callback?code=c'],
    ['a name that begins like ours', `${DASHBOARD}.evil.example/auth/callback?code=c`],
    ['our host as a user name', 'https://dashboard.uwumat9.com@evil.example/auth/callback?code=c'],
    ['another path of ours', `${DASHBOARD}/auth/callback-else?code=c`],
    ['a path under the callback', `${DASHBOARD}/auth/callback/x?code=c`],
    ['plain http', 'http://dashboard.uwumat9.com/auth/callback?code=c'],
    ['a relative address', '/auth/callback?code=c'],
    ['an error in the query', `${DASHBOARD}/auth/callback?error=access_denied&code=c`],
    ['an error in the fragment', `${DASHBOARD}/auth/callback?code=c#error=access_denied&error_code=otp_expired`],
    ['no code', `${DASHBOARD}/auth/callback#access_token=a`],
  ])('goes to the sign-in page when the answer points at %s', async (_what, location) => {
    redirecting(location)
    expect(await went()).toBe(FAILED)
  })

  it.each([
    ['answers without a redirect', () => fetcher.mockResolvedValue(Response.json({ msg: 'no' }, { status: 400 }))],
    ['breaks', () => fetcher.mockResolvedValue(new Response(null, { status: 500 }))],
    ['says nothing', () => fetcher.mockRejectedValue(new DOMException('timed out', 'TimeoutError'))],
  ])('goes to the sign-in page when the service %s, and logs no token', async (_what, arrange) => {
    const log = serverLog()
    arrange()
    expect(await went()).toBe(FAILED)
    expect(log()).not.toContain(TOKEN)
  })

  it.each([
    ['no token', { type: 'signup' }],
    ['no type', { token: TOKEN }],
    ['a type nobody sends', { token: TOKEN, type: 'sms' }],
    ['a token too long', { token: 'a'.repeat(513), type: 'signup' }],
  ])('asks nobody about a link with %s', async (_what, params) => {
    expect(await went(link(params))).toBe(FAILED)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('trades a link while the move settles, as it will after it', async () => {
    vi.stubEnv('DATABASE_PHASE', 'settling')
    redirecting(`${DASHBOARD}/auth/callback?code=c-1`)
    expect(await went()).not.toBe(FAILED)
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it.each(['supabase', 'moving'])('asks nobody in the phase %s', async (phase) => {
    vi.stubEnv('DATABASE_PHASE', phase)
    expect(await went()).toBe(FAILED)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('stops asking for an address that knocks too often, and goes on for another', async () => {
    redirecting(`${DASHBOARD}/auth/callback?code=c-1`)
    for (let i = 0; i < 10; i += 1) await went()
    expect(await went()).toBe(FAILED)
    expect(fetcher).toHaveBeenCalledTimes(10)
    expect(await went(link(undefined, '203.0.113.8'))).not.toBe(FAILED)
  })

  it('spends no token on a HEAD, which a mail scanner sends', async () => {
    expect((await HEAD()).status).toBe(200)
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('a link that could not be traded', () => {
  const params = { token: TOKEN, type: 'signup', redirect_to: `${DASHBOARD}/auth/callback?next=%2Finvite%2Fabc` }

  it('keeps the page the sign-in started from, for the next try', async () => {
    redirecting(`${DASHBOARD}/auth/callback?error=access_denied`)
    expect(await went(link(params))).toBe(`${FAILED}&next=%2Finvite%2Fabc`)
  })

  it('keeps no page that is not ours', async () => {
    redirecting(`${DASHBOARD}/auth/callback?error=access_denied`)
    expect(await went(link({ ...params, redirect_to: `${DASHBOARD}/auth/callback?next=https%3A%2F%2Fevil.example` }))).toBe(FAILED)
  })
})

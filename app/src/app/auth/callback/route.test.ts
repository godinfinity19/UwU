import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'


/** The mail link's and the OAuth callback: the code traded for a session, then the page the sign-in started from. */

const state = vi.hoisted(() => ({ refused: false }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { exchangeCodeForSession: async () => ({ error: state.refused ? { message: 'expired' } : null }) },
  }),
}))

const { GET } = await import('./route')

const DASHBOARD = 'https://dashboard.uwumat9.com'
const arrive = async (query: string) => (await GET(new Request(`${DASHBOARD}/auth/callback?${query}`))).headers.get('location')

beforeEach(() => {
  state.refused = false
  vi.stubEnv('DASHBOARD_URL', DASHBOARD)
})
afterEach(() => vi.unstubAllEnvs())

describe('the sign-in callback', () => {
  it('lands where the sign-in started', async () => {
    expect(await arrive('code=c&next=%2Finvite%2Fabc')).toBe(`${DASHBOARD}/invite/abc`)
  })

  it.each(['code=c&next=%2Finvite%2Fabc', 'next=%2Finvite%2Fabc'])('keeps that page for the next try when it did not go through: %s', async (query) => {
    state.refused = true
    expect(await arrive(query)).toBe(`${DASHBOARD}/login?error=auth_callback&next=%2Finvite%2Fabc`)
  })

  it('says nothing of a page when it was the overview', async () => {
    state.refused = true
    expect(await arrive('code=c')).toBe(`${DASHBOARD}/login?error=auth_callback`)
  })
})

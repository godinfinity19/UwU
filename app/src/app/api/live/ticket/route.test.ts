import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LIVE_SOCKET_PATH } from '@/lib/live/protocol'
import { verifyLiveTicket } from '@/lib/live/ticket'

/**
 * The page's half of the live gate: a ticket only for a signed-in person, only
 * for an organisation chosen from their memberships, never cached.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const SECOND_ORG = '33333333-3333-4333-8333-333333333333'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const USER = '22222222-2222-4222-8222-222222222222'
const KEY = new Uint8Array(32).fill(5)

const state = vi.hoisted(() => ({
  active: (): Promise<unknown> => Promise.reject(new Error('unauthenticated')),
  told: [] as unknown[][],
}))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({}) }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: () => state.active() }))

const { GET } = await import('./route')

const org = (id: string): object => ({ id, name: 'Shop', slug: 'shop', avatarUrl: null, role: 'member', memberCount: 2 })

function signedIn(): void {
  state.active = async () => ({ userId: USER, orgId: ORG, role: 'member', org: org(ORG), orgs: [org(ORG), org(SECOND_ORG)] })
}

const ask = (query = ''): Promise<Response> => GET(new Request(`https://dashboard.uwumat9.com/api/live/ticket${query}`))

describe('GET /api/live/ticket', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'))
    state.told = []
    signedIn()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("mints a ticket the Worker accepts, for the person's active organisation", async () => {
    const response = await ask()
    const body = (await response.json()) as { ticket: string; path: string; orgId: string }

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ orgId: ORG, path: LIVE_SOCKET_PATH })
    await expect(verifyLiveTicket(KEY, body.ticket)).resolves.toMatchObject({ orgId: ORG, userId: USER })
  })

  it('mints for another organisation the person belongs to, when the page names it', async () => {
    const body = (await (await ask(`?org=${SECOND_ORG}`)).json()) as { ticket: string; orgId: string }

    expect(body.orgId).toBe(SECOND_ORG)
    await expect(verifyLiveTicket(KEY, body.ticket)).resolves.toMatchObject({ orgId: SECOND_ORG })
  })

  it('refuses an organisation the person does not belong to', async () => {
    const response = await ask(`?org=${OTHER_ORG}`)

    expect(response.status).toBe(403)
    expect(await response.json()).not.toHaveProperty('ticket')
  })

  it('refuses without a session', async () => {
    state.active = () => Promise.reject(new Error('unauthenticated'))

    expect((await ask()).status).toBe(401)
    expect(state.told).toEqual([])
  })

  it('answers 503 when the memberships cannot be read, and tells why', async () => {
    const broke = new Error('database unreachable')
    state.active = () => Promise.reject(broke)

    expect((await ask()).status).toBe(503)
    expect(state.told).toEqual([['live.ticket', expect.any(String), 'error', {}, { cause: broke }]])
  })

  it('is never cached', async () => {
    expect((await ask()).headers.get('cache-control')).toBe('no-store')
  })
})

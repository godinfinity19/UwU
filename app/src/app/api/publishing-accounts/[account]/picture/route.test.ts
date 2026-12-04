import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemberRole } from '@/lib/org/types'
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The picture of a connected account (a YouTube channel's), for a member of the organisation that connected it: an
 * in-memory Supabase plays the database and a fake `fetch` plays YouTube's picture host. What is promised: the page
 * names an account, never an address, so this origin cannot be asked for a picture of anyone's choosing; an account of
 * another organisation, a name that is not an account, or an account with no picture has none and nothing is fetched
 * for it; and only a small picture is ever handed on, as what its own first bytes say it is.
 */

vi.mock('server-only', () => ({}))

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const ACCOUNT = '77777777-7777-4777-8777-777777777771'
const THEIR_ACCOUNT = '77777777-7777-4777-8777-777777777772'
const BARE_ACCOUNT = '77777777-7777-4777-8777-777777777773'
const PICTURE = 'https://yt3.ggpht.com/corner-shop=s240-c-k-c0x00ffffff-no-rj'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'viewer' as MemberRole }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))

const { GET } = await import('./route')

let asked: string[]

function hostAnswers(handler: () => Response): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    return Promise.resolve(handler())
  })
}

const ask = (account: string): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/publishing-accounts/${account}/picture`), { params: Promise.resolve({ account }) })

beforeEach(() => {
  asked = []
  state.role = 'viewer'
  state.db = fakeDatabase()
  state.db.tables.publishing_accounts = [
    { id: ACCOUNT, org_id: ORG, platform: 'youtube', picture_url: PICTURE },
    { id: THEIR_ACCOUNT, org_id: OTHER_ORG, platform: 'youtube', picture_url: 'https://yt3.ggpht.com/theirs' },
    { id: BARE_ACCOUNT, org_id: ORG, platform: 'facebook', picture_url: null },
  ]
  hostAnswers(() => new Response(PNG.slice(), { headers: { 'content-type': 'image/png' } }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the picture of a connected account', () => {
  it('is the picture kept with the account, handed on as what it is and kept a day for this person', async () => {
    const res = await ask(ACCOUNT)
    expect(res.status).toBe(200)
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...PNG])
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(asked).toEqual([PICTURE])
    // the account was read in the person's organisation
    const read = state.db.queries.find((query) => query.table === 'publishing_accounts')
    expect(read?.filters).toContainEqual(['org_id', 'eq', ORG])
  })

  it('has none for an account of another organisation, a name that is not an account, or an account without one', async () => {
    expect((await ask(THEIR_ACCOUNT)).status).toBe(404)
    expect((await ask('not-an-account')).status).toBe(404)
    expect((await ask(`${ACCOUNT}/../x`)).status).toBe(404)
    expect((await ask(BARE_ACCOUNT)).status).toBe(404)
    expect(asked).toEqual([])
  })

  it('has none when the host’s answer is not a small picture, and never stores a refusal', async () => {
    hostAnswers(() => new Response('<svg onload="alert(1)"></svg>', { headers: { 'content-type': 'image/svg+xml' } }))
    const res = await ask(ACCOUNT)
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('')
  })
})

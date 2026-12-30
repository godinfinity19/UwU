import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * THE GATE (`getActiveOrg`): the organization a request acts as is chosen FROM
 * the caller's memberships, never taken from the cookie. The cookie is
 * zone-wide and unsigned — any subdomain can write it — so it may only select
 * among organizations the database already says this user belongs to. Every
 * server action and loader inherits its tenant isolation from this one choice.
 */

const ME = 'u-1'
const OLDEST = '11111111-1111-4111-8111-111111111111'
const NEWER = '22222222-2222-4222-8222-222222222222'
const STRANGERS = '33333333-3333-4333-8333-333333333333'

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, cookie: undefined as string | undefined }))

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === '__Host-uwu_org' && state.cookie !== undefined ? { name, value: state.cookie } : undefined) }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

const { getActiveOrg } = await import('./active')

/** `getActiveOrg` takes the person's own client; only its `auth.getUser()` is read. */
const userClient = () => fakeClient(state.db, 'user') as unknown as Parameters<typeof getActiveOrg>[0]

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.user = { id: ME }
  state.cookie = undefined
  state.db.tables.memberships = [
    { user_id: ME, org_id: NEWER, role: 'viewer', created_at: '2026-10-20T00:00:00Z' },
    { user_id: ME, org_id: OLDEST, role: 'owner', created_at: '2026-07-09T00:00:00Z' },
    { user_id: 'u-2', org_id: STRANGERS, role: 'owner', created_at: '2026-07-01T00:00:00Z' },
    { user_id: 'u-2', org_id: NEWER, role: 'owner', created_at: '2026-10-19T00:00:00Z' },
  ]
  state.db.tables.organizations = [
    { id: OLDEST, name: 'Acme Trading', slug: 'acme', avatar_url: null },
    { id: NEWER, name: 'Partner Shop', slug: 'partner', avatar_url: null },
    { id: STRANGERS, name: 'Someone Else', slug: 'else', avatar_url: null },
  ]
})

describe('getActiveOrg — the organization a request acts as', () => {
  it('ignores a cookie that names an organization the caller does not belong to', async () => {
    state.cookie = STRANGERS
    const active = await getActiveOrg(userClient())
    expect(active.orgId).toBe(OLDEST)
    expect(active.role).toBe('owner')
    expect(active.orgs.map((o) => o.id)).not.toContain(STRANGERS)
  })

  it('selects one of the caller’s own organizations, with the caller’s role in it', async () => {
    state.cookie = NEWER
    const active = await getActiveOrg(userClient())
    expect(active.orgId).toBe(NEWER)
    // the caller's role there, not the role another member holds in the same organization
    expect(active.role).toBe('viewer')
  })

  it('falls back to the oldest membership with no cookie or a malformed one', async () => {
    for (const cookie of [undefined, '', 'not-an-id', `${OLDEST}'; drop table memberships; --`]) {
      state.cookie = cookie
      expect((await getActiveOrg(userClient())).orgId).toBe(OLDEST)
    }
  })

  it('lists the caller’s organizations, oldest first, with their member counts', async () => {
    const { orgs } = await getActiveOrg(userClient())
    expect(orgs.map((o) => [o.id, o.role, o.memberCount])).toEqual([
      [OLDEST, 'owner', 1],
      [NEWER, 'viewer', 2],
    ])
  })

  it('fails loudly with no session, and with no membership at all', async () => {
    state.db.user = null
    await expect(getActiveOrg(userClient())).rejects.toThrow('unauthenticated')

    state.db.user = { id: 'u-nobody' }
    await expect(getActiveOrg(userClient())).rejects.toThrow(/no organization/)
  })

  it('reads the memberships that authorise the request through the server, by the session’s user id', async () => {
    await getActiveOrg(userClient())
    const membershipRead = state.db.queries.find((q) => q.table === 'memberships')
    expect(membershipRead?.client).toBe('admin')
    expect(membershipRead?.filters).toEqual([['user_id', 'eq', ME]])
  })
})

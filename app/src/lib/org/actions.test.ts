import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemberRole } from '@/lib/org/types'
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase'

/**
 * The only writers of `organizations`, `memberships` and `invitations` since
 * migration 0017 — so their checks are the whole defence. An in-memory
 * Supabase plays the database and records every query; the caller's role in
 * the active organization is whatever the test says. What is proven: who may
 * do what to whom, that every write is scoped to the caller's organization,
 * and that an invitation becomes a membership exactly once.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const VIEWER = '00000000-0000-4000-8000-000000000004'
const OUTSIDER = '00000000-0000-4000-8000-000000000005'
const TOKEN = 'A'.repeat(32)
const LATER = '2999-01-01T00:00:00.000Z'
const NEW_ORG = '55555555-5555-4555-8555-555555555555'
/** The key a create dialog sends with every press, made once when it opens (W-246). */
const REQUEST = '66666666-6666-4666-8666-666666666666'
const ANOTHER_REQUEST = '77777777-7777-4777-8777-777777777777'

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  actor: { userId: '', role: 'owner' as MemberRole },
  cookies: new Map<string, string>(),
  /** How the cookie last set is to be kept. */
  kept: {} as Record<string, unknown>,
}))

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    set: (name: string, value: string, options: Record<string, unknown>) => {
      state.cookies.set(name, value)
      state.kept = options
    },
    get: () => undefined,
  }),
}))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/org/active', () => ({
  ORG_COOKIE: '__Host-uwu_org',
  getActiveOrg: async () => ({
    userId: state.actor.userId,
    orgId: ORG,
    role: state.actor.role,
    org: { id: ORG, name: 'Acme', slug: 'acme', avatarUrl: null, role: state.actor.role, memberCount: 4 },
    orgs: [],
  }),
  listMemberships: async (userId: string) =>
    (state.db.tables.memberships ?? []).filter((m) => m.user_id === userId).map((m) => ({ id: m.org_id, role: m.role })),
}))

const actions = await import('./actions')

const as = (userId: string, role: MemberRole) => {
  state.actor = { userId, role }
  state.db.user = { id: userId }
}

const writes = () => queriesBy(state.db, 'admin').filter((q) => q.op !== 'select')
const endedInvitations = () => (state.db.tables.invitations ?? []).filter((i) => i.revoked_at !== null).map((i) => i.id)
const membership = (orgId: string, userId: string) => state.db.tables.memberships?.find((m) => m.org_id === orgId && m.user_id === userId)
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(fields)) data.set(k, v)
  return data
}

const invitation = (overrides: Row = {}): Row => ({
  id: '33333333-3333-4333-8333-333333333333',
  org_id: ORG,
  email: 'new@example.com',
  role: 'member',
  token: TOKEN,
  invited_by: OWNER,
  accepted_at: null,
  accepted_by: null,
  revoked_at: null,
  expires_at: LATER,
  ...overrides,
})

beforeEach(() => {
  state.db = fakeDatabase()
  state.cookies = new Map()
  state.db.tables.memberships = [
    { org_id: ORG, user_id: OWNER, role: 'owner' },
    { org_id: ORG, user_id: ADMIN, role: 'admin' },
    { org_id: ORG, user_id: MEMBER, role: 'member' },
    { org_id: ORG, user_id: VIEWER, role: 'viewer' },
    { org_id: OTHER_ORG, user_id: OUTSIDER, role: 'owner' },
  ]
  state.db.tables.profiles = [
    { user_id: MEMBER, email: 'axb@example.com' },
    { user_id: OUTSIDER, email: 'outsider@example.com' },
  ]
  state.db.tables.invitations = []
  as(OWNER, 'owner')
})

describe('changeRole', () => {
  it('is the owner’s alone, and never on yourself', async () => {
    as(ADMIN, 'admin')
    expect(await actions.changeRole(MEMBER, 'admin')).toEqual({ ok: false, key: 'err.forbidden' })
    as(OWNER, 'owner')
    expect(await actions.changeRole(OWNER, 'viewer')).toEqual({ ok: false, key: 'team.err.self' })
    expect(writes()).toHaveLength(0)
  })

  it('changes a member of this organization only — scoped by organization and person', async () => {
    expect(await actions.changeRole(OUTSIDER, 'viewer')).toEqual({ ok: false, key: 'err.notFound' })
    expect(await actions.changeRole(MEMBER, 'admin')).toEqual({ ok: true, key: 'team.roleChanged' })
    expect(membership(ORG, MEMBER)?.role).toBe('admin')
    expect(membership(OTHER_ORG, OUTSIDER)?.role).toBe('owner')
    expect(writes()[0]?.filters).toEqual([
      ['org_id', 'eq', ORG],
      ['user_id', 'eq', MEMBER],
    ])
  })

  it('answers the database’s last-owner guard by name', async () => {
    state.db.failures['memberships:update'] = { code: 'P0001', message: 'An organization must keep at least one owner.' }
    expect(await actions.changeRole(ADMIN, 'member')).toEqual({ ok: false, key: 'team.err.lastOwner' })
  })

  it('ends the pending invitations the new role could not send, and keeps the rest', async () => {
    state.db.tables.memberships?.push({ org_id: ORG, user_id: OUTSIDER, role: 'owner' })
    state.db.tables.invitations = [
      invitation({ id: 'by-owner-as-owner', role: 'owner', invited_by: OUTSIDER }),
      invitation({ id: 'by-owner-as-admin', role: 'admin', invited_by: OUTSIDER }),
      invitation({ id: 'by-admin', role: 'member', invited_by: ADMIN }),
    ]
    expect(await actions.changeRole(OUTSIDER, 'admin')).toEqual({ ok: true, key: 'team.roleChangedAndInvites' })
    expect(endedInvitations()).toEqual(['by-owner-as-owner'])
    expect(await actions.changeRole(OUTSIDER, 'owner')).toEqual({ ok: true, key: 'team.roleChanged' })
    expect(await actions.changeRole(ADMIN, 'member')).toEqual({ ok: true, key: 'team.roleChangedAndInvites' })
    expect(endedInvitations()).toEqual(['by-owner-as-owner', 'by-admin'])
  })
})

describe('removeMember', () => {
  it('lets an admin remove members and viewers, never an owner or another admin', async () => {
    as(ADMIN, 'admin')
    expect(await actions.removeMember(OWNER)).toEqual({ ok: false, key: 'err.forbidden' })
    expect(membership(ORG, OWNER)).toBeDefined()
    expect(await actions.removeMember(VIEWER)).toEqual({ ok: true, key: 'team.removed' })
    expect(membership(ORG, VIEWER)).toBeUndefined()
  })

  it('refuses a member and a viewer outright, and removes only within this organization', async () => {
    as(MEMBER, 'member')
    expect(await actions.removeMember(VIEWER)).toEqual({ ok: false, key: 'err.forbidden' })
    as(OWNER, 'owner')
    expect(await actions.removeMember(OUTSIDER)).toEqual({ ok: false, key: 'err.notFound' })
    expect(membership(OTHER_ORG, OUTSIDER)).toBeDefined()
  })

  it('deletes only the role it checked, so a promotion in between is not removed by a stale decision', async () => {
    as(ADMIN, 'admin')
    // the member is promoted to admin after the check reads them
    state.db.beforeWrite = (q) => {
      if (q.table === 'memberships' && q.op === 'delete') {
        const target = membership(ORG, MEMBER)
        if (target) target.role = 'admin'
      }
    }
    expect(await actions.removeMember(MEMBER)).toEqual({ ok: false, key: 'err.notFound' })
    expect(membership(ORG, MEMBER)?.role).toBe('admin')
  })

  it('ends every pending invitation the person had sent here, and nobody else’s', async () => {
    const before = '2026-10-01T00:00:00.000Z'
    state.db.tables.invitations = [
      invitation({ id: 'theirs', role: 'admin', invited_by: ADMIN }),
      invitation({ id: 'theirs-used', invited_by: ADMIN, accepted_at: before }),
      invitation({ id: 'theirs-elsewhere', org_id: OTHER_ORG, invited_by: ADMIN }),
      invitation({ id: 'the-owner’s', invited_by: OWNER }),
    ]
    expect(await actions.removeMember(ADMIN)).toEqual({ ok: true, key: 'team.removedAndInvites' })
    expect(endedInvitations()).toEqual(['theirs'])
  })

  it('says nothing of invitations when the person had none left to end', async () => {
    const before = '2026-10-01T00:00:00.000Z'
    state.db.tables.invitations = [invitation({ invited_by: ADMIN, revoked_at: before })]
    expect(await actions.removeMember(ADMIN)).toEqual({ ok: true, key: 'team.removed' })
    expect(state.db.tables.invitations[0]?.revoked_at).toBe(before)
  })

  it('removes the member even when their invitations could not be ended, and says no more than that', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    state.db.tables.invitations = [invitation({ invited_by: ADMIN })]
    state.db.failures['invitations:update'] = { code: '08006', message: 'connection failure' }
    expect(await actions.removeMember(ADMIN)).toEqual({ ok: true, key: 'team.removed' })
    expect(membership(ORG, ADMIN)).toBeUndefined()
    expect(warned).toHaveBeenCalledOnce()
    warned.mockRestore()
  })
})

describe('inviteMember', () => {
  it('lets only roles that invite invite, and an admin never as owner', async () => {
    as(VIEWER, 'viewer')
    expect(await actions.inviteMember(form({ email: 'x@example.com', role: 'member' }))).toEqual({ ok: false, key: 'err.forbidden' })
    as(ADMIN, 'admin')
    expect(await actions.inviteMember(form({ email: 'x@example.com', role: 'owner' }))).toEqual({ ok: false, key: 'team.err.inviteOwner' })
    expect(writes()).toHaveLength(0)
  })

  it('creates a single-use invitation in this organization and hands the link back to the inviter', async () => {
    const res = await actions.inviteMember(form({ email: 'New@Example.com', role: 'viewer' }))
    expect(res.ok).toBe(true)
    const [insert] = writes()
    const row = insert?.values as Row
    expect(row).toMatchObject({ org_id: ORG, email: 'new@example.com', role: 'viewer', invited_by: OWNER })
    expect(String(row.token)).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(res.ok && res.params).toEqual({ link: `/invite/${String(row.token)}` })
  })

  it('knows who is already in, matching the e-mail literally — an underscore is not a wildcard', async () => {
    expect(await actions.inviteMember(form({ email: 'axb@example.com' }))).toEqual({ ok: false, key: 'team.err.alreadyMember' })
    // `a_b` must not match the member `axb`
    expect((await actions.inviteMember(form({ email: 'a_b@example.com' }))).ok).toBe(true)
    // someone in ANOTHER organization is invitable here
    expect((await actions.inviteMember(form({ email: 'outsider@example.com' }))).ok).toBe(true)
  })

  /** Ids of the invitations that carry a revocation: a row just written has no such column yet. */
  const revoked = () => (state.db.tables.invitations ?? []).filter((row) => row.revoked_at).map((row) => row.id)

  it('ends a pending invitation the door would refuse before it writes a new one to that address', async () => {
    const dead: Row[] = [
      { invited_by: null },
      { invited_by: OUTSIDER },
      { invited_by: ADMIN, role: 'owner' },
      { invited_by: ADMIN, expires_at: '2020-01-01T00:00:00.000Z' },
    ]
    for (const overrides of dead) {
      state.db.tables.invitations = [invitation({ id: 'dead', email: 'x@example.com', ...overrides })]
      expect((await actions.inviteMember(form({ email: 'x@example.com' }))).ok, JSON.stringify(overrides)).toBe(true)
      expect(revoked(), JSON.stringify(overrides)).toEqual(['dead'])
      expect(state.db.tables.invitations).toHaveLength(2)
    }
  })

  it('leaves a pending invitation that still works, and writes nothing when it cannot tell', async () => {
    state.db.tables.invitations = [invitation({ id: 'live', email: 'x@example.com', invited_by: ADMIN })]
    await actions.inviteMember(form({ email: 'x@example.com' }))
    expect(revoked()).toEqual([])

    state.db.failures = { 'invitations:select': { code: '08006', message: 'connection failure' } }
    expect(await actions.inviteMember(form({ email: 'y@example.com' }))).toEqual({ ok: false, key: 'err.unexpected' })
    expect(state.db.tables.invitations.map((row) => row.email)).toEqual(['x@example.com', 'x@example.com'])

    // the sender's role cannot be read: the invitation is not ended on a guess
    state.db.failures = { 'memberships:select': { code: '08006', message: 'connection failure' } }
    expect(await actions.inviteMember(form({ email: 'x@example.com' }))).toEqual({ ok: false, key: 'err.unexpected' })
    expect(revoked()).toEqual([])
  })

  // ADR-102 decision 5: a read that a write stands on stops the write when it fails, instead of switching the guard off
  it('writes no invitation when it could not read who is already in', async () => {
    for (const table of ['profiles', 'memberships']) {
      state.db.failures = { [`${table}:select`]: { code: '08006', message: 'connection failure' } }
      // the member's address: both reads are needed to know they are already in
      expect(await actions.inviteMember(form({ email: 'axb@example.com' })), table).toEqual({ ok: false, key: 'err.unexpected' })
    }
    expect(writes()).toHaveLength(0)
    expect(state.db.tables.invitations).toEqual([])
  })
})

describe('revokeInvite', () => {
  it('revokes a live invitation of this organization; an admin cannot touch an owner invitation', async () => {
    state.db.tables.invitations = [invitation({ role: 'owner' }), invitation({ id: '44444444-4444-4444-8444-444444444444', token: 'B'.repeat(32), org_id: OTHER_ORG })]
    as(ADMIN, 'admin')
    expect(await actions.revokeInvite('33333333-3333-4333-8333-333333333333')).toEqual({ ok: false, key: 'err.forbidden' })
    as(OWNER, 'owner')
    expect(await actions.revokeInvite('44444444-4444-4444-8444-444444444444')).toEqual({ ok: false, key: 'err.notFound' })
    expect(await actions.revokeInvite('33333333-3333-4333-8333-333333333333')).toEqual({ ok: true, key: 'team.revoked' })
    expect(state.db.tables.invitations?.[0]?.revoked_at).toEqual(expect.any(String))
    expect(state.db.tables.invitations?.[1]?.revoked_at).toBeNull()
  })
})

describe('acceptInvite', () => {
  beforeEach(() => {
    state.db.tables.invitations = [invitation()]
    as(OUTSIDER, 'owner') // the outsider owns another organization and is joining this one
  })

  it('claims the invitation, grants exactly its role in its organization, and switches there', async () => {
    expect(await actions.acceptInvite(TOKEN)).toEqual({ ok: true, key: 'invite.joined' })
    expect(membership(ORG, OUTSIDER)?.role).toBe('member')
    expect(state.db.tables.invitations?.[0]).toMatchObject({ accepted_by: OUTSIDER })
    expect(state.cookies.get('__Host-uwu_org')).toBe(ORG)

    const claim = writes().find((q) => q.table === 'invitations')
    expect(claim?.filters.map(([column, test]) => `${column} ${test}`)).toEqual([
      'id eq',
      'org_id eq',
      'accepted_at is',
      'revoked_at is',
      'expires_at gt',
    ])
  })

  it('becomes a membership once: a used, revoked or expired link is refused with its reason', async () => {
    const cases: [Row, string][] = [
      [{ accepted_at: '2026-10-01T00:00:00.000Z' }, 'invite.err.used'],
      [{ revoked_at: '2026-10-01T00:00:00.000Z' }, 'invite.err.revoked'],
      [{ expires_at: '2020-01-01T00:00:00.000Z' }, 'invite.err.expired'],
    ]
    for (const [overrides, key] of cases) {
      state.db.tables.invitations = [invitation(overrides)]
      expect(await actions.acceptInvite(TOKEN)).toEqual({ ok: false, key })
    }
    expect(membership(ORG, OUTSIDER)).toBeUndefined()
  })

  it('is refused once whoever sent it could not send it any more', async () => {
    const cases: [string, Row][] = [
      ['they left', { invited_by: '00000000-0000-4000-8000-00000000000f' }],
      ['they are an owner of another organisation alone', { invited_by: OUTSIDER }],
      ['their role does not invite', { invited_by: MEMBER }],
      ['their role does not give this one', { invited_by: ADMIN, role: 'owner' }],
      ['their account is gone', { invited_by: null }],
    ]
    for (const [why, overrides] of cases) {
      state.db.tables.invitations = [invitation(overrides)]
      expect(await actions.acceptInvite(TOKEN), why).toEqual({ ok: false, key: 'invite.err.revoked' })
    }
    expect(membership(ORG, OUTSIDER)).toBeUndefined()
    expect(writes()).toHaveLength(0)
  })

  it('never calls the link dead because it could not read who sent it', async () => {
    state.db.failures['memberships:select'] = { code: '08006', message: 'connection failure' }
    expect(await actions.acceptInvite(TOKEN)).toEqual({ ok: false, key: 'err.unexpected' })
    expect(writes()).toHaveLength(0)
  })

  it('loses a race cleanly: when someone else claims it first, nobody is joined twice', async () => {
    state.db.beforeWrite = (q) => {
      if (q.table === 'invitations' && q.op === 'update') {
        const live = state.db.tables.invitations?.[0]
        if (live) live.accepted_at = new Date().toISOString()
      }
    }
    expect(await actions.acceptInvite(TOKEN)).toEqual({ ok: false, key: 'invite.err.used' })
    expect(membership(ORG, OUTSIDER)).toBeUndefined()
  })

  it('releases its claim when the membership cannot be written, so the link still works', async () => {
    state.db.failures['memberships:upsert'] = { code: '23503', message: 'insert violates foreign key' }
    expect((await actions.acceptInvite(TOKEN)).ok).toBe(false)
    expect(state.db.tables.invitations?.[0]).toMatchObject({ accepted_at: null, accepted_by: null })
  })

  it('refuses a token that was never minted without asking the database', async () => {
    expect(await actions.acceptInvite('../../etc')).toEqual({ ok: false, key: 'invite.err.invalid' })
    expect(state.db.queries).toHaveLength(0)
  })
})

describe('switchOrg and createOrg', () => {
  it('switches only into an organization the caller belongs to', async () => {
    expect(await actions.switchOrg(OTHER_ORG)).toEqual({ ok: false, key: 'org.err.notMember' })
    expect(state.cookies.has('__Host-uwu_org')).toBe(false)
    as(OUTSIDER, 'owner')
    expect(await actions.switchOrg(OTHER_ORG)).toEqual({ ok: true, key: 'org.switched' })
    expect(state.cookies.get('__Host-uwu_org')).toBe(OTHER_ORG)
    // the dashboard’s host alone keeps it, and only the server reads it
    expect(state.kept).toEqual({ path: '/', secure: true, httpOnly: true, sameSite: 'lax', maxAge: 31_536_000 })
  })

  it('provisions an organization owned by the session’s user — never by an id the form sends', async () => {
    state.db.functions.provision_org = () => ({ data: NEW_ORG, error: null })
    const res = await actions.createOrg(form({ name: 'Second Shop', slug: 'second-shop', request: REQUEST, p_owner: OUTSIDER }))
    expect(res).toEqual({ ok: true, key: 'org.created', params: { name: 'Second Shop' } })
    expect(state.db.calls).toEqual([
      {
        client: 'admin',
        fn: 'provision_org',
        args: { p_name: 'Second Shop', p_slug: 'second-shop', p_owner: OWNER, p_request_key: REQUEST },
        headers: { 'x-uwu-idempotent': 'yes' },
      },
    ])
    expect(state.cookies.get('__Host-uwu_org')).toBe(NEW_ORG)
  })

  it('reads a taken slug from the unique index', async () => {
    state.db.functions.provision_org = () => ({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } })
    expect(await actions.createOrg(form({ name: 'Acme', slug: 'acme', request: REQUEST }))).toEqual({ ok: false, key: 'org.err.slugTaken' })
  })

  it('refuses a request that does not carry its key, before it asks the database', async () => {
    expect(await actions.createOrg(form({ name: 'Acme', slug: 'acme' }))).toEqual({ ok: false, key: 'err.invalid' })
    expect(await actions.createOrg(form({ name: 'Acme', slug: 'acme', request: 'acme-1' }))).toEqual({ ok: false, key: 'err.invalid' })
    expect(state.db.calls).toEqual([])
  })

  // W-246: the organization was made and its answer lost, so the person was told it was not saved and pressed again
  it('chooses the organization a lost answer made when pressed again, and makes no second one', async () => {
    for (const name of ['Acme Studio', 'متجر هشام']) {
      const db = provisioning()
      state.cookies.clear()
      db.loseNext()
      const first = await actions.createOrg(form({ name, request: REQUEST }))
      expect(first).toMatchObject({ ok: false, key: 'err.saveFailed' })
      expect(await actions.createOrg(form({ name, request: REQUEST }))).toEqual({ ok: true, key: 'org.created', params: { name } })
      expect(db.orgs).toHaveLength(1)
      expect(state.cookies.get('__Host-uwu_org')).toBe(db.orgs[0]?.id)
    }
  })

  it('refuses a key it has seen when the request asks for another name', async () => {
    const db = provisioning()
    expect(await actions.createOrg(form({ name: 'Acme Studio', request: REQUEST }))).toMatchObject({ ok: true })
    expect(await actions.createOrg(form({ name: 'Acme Renamed', request: REQUEST }))).toEqual({ ok: false, key: 'err.invalid' })
    expect(db.orgs.map((o) => o.name)).toEqual(['Acme Studio'])
  })

  it('makes a second organization for a second request, and tells a taken slug for it', async () => {
    const db = provisioning()
    expect(await actions.createOrg(form({ name: 'Acme Studio', request: REQUEST }))).toMatchObject({ ok: true })
    expect(await actions.createOrg(form({ name: 'Acme Studio', request: ANOTHER_REQUEST }))).toEqual({ ok: false, key: 'org.err.slugTaken' })
    expect(await actions.createOrg(form({ name: 'Acme Studio', slug: 'acme-two', request: ANOTHER_REQUEST }))).toMatchObject({ ok: true })
    expect(db.orgs.map((o) => o.slug)).toEqual(['acme-studio', 'acme-two'])
  })

  it('provisions as before, once a press, where the database has no keyed door yet', async () => {
    const lines: string[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => void lines.push(args.join(' ')))
    try {
      state.db.functions.provision_org = (args) =>
        'p_request_key' in args
          ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.provision_org(p_name, p_owner, p_request_key, p_slug) in the schema cache' } }
          : { data: NEW_ORG, error: null }
      expect(await actions.createOrg(form({ name: 'Second Shop', slug: 'second-shop', request: REQUEST }))).toEqual({ ok: true, key: 'org.created', params: { name: 'Second Shop' } })
      expect(state.db.calls.map(({ args, headers }) => ({ args, headers }))).toEqual([
        { args: { p_name: 'Second Shop', p_slug: 'second-shop', p_owner: OWNER, p_request_key: REQUEST }, headers: { 'x-uwu-idempotent': 'yes' } },
        { args: { p_name: 'Second Shop', p_slug: 'second-shop', p_owner: OWNER }, headers: undefined },
      ])
      expect(state.cookies.get('__Host-uwu_org')).toBe(NEW_ORG)
      expect(lines).toEqual([`[org] request ${REQUEST}: the database has no keyed provision_org yet (migration 0037), so it is sent once, without its key`])
    } finally {
      warn.mockRestore()
    }
  })
})

/**
 * `provision_org` as migration 0037 makes it (`src/test/sql/organizations-once.test.ts` holds the database to it): a
 * slug is unique, and one person's request key makes one organization however often it is sent. `loseNext` drops the
 * answer of the next call after its organization is made, as a connection cut after the commit does.
 */
function provisioning(): { orgs: { id: string; name: unknown; slug: string; owner: unknown; key: unknown }[]; loseNext: () => void } {
  const orgs: { id: string; name: unknown; slug: string; owner: unknown; key: unknown }[] = []
  let losing = false
  state.db.functions.provision_org = (args) => {
    let made = orgs.find((o) => args.p_request_key !== undefined && o.owner === args.p_owner && o.key === args.p_request_key)
    if (made && made.name !== args.p_name) return { data: null, error: { code: '22023', message: 'this request key asked for another organization' } }
    if (!made) {
      if (orgs.some((o) => o.slug === args.p_slug)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "organizations_slug_key"' } }
      made = { id: `5555555${orgs.length}-5555-4555-8555-555555555555`, name: args.p_name, slug: String(args.p_slug), owner: args.p_owner, key: args.p_request_key }
      orgs.push(made)
    }
    if (!losing) return { data: made.id, error: null }
    losing = false
    return { data: null, error: { code: '', message: 'TypeError: fetch failed' } }
  }
  return { orgs, loseNext: () => void (losing = true) }
}

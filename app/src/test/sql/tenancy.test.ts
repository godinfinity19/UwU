import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Who may change an organization's roster, as Postgres itself decides it.
 *
 * The server writes these tables with the service role, after `can()` has
 * checked the caller (`lib/org/actions.ts`). What these tests pin down is the
 * OTHER door: a signed-in user holds a session JWT and the public anon key,
 * and can talk to PostgREST directly. Whatever the policies allow on that path
 * is what a malicious member can do, whatever the UI hides.
 */

type Cast = {
  db: PGlite
  orgId: string
  owner: TestUser
  admin: TestUser
  member: TestUser
  viewer: TestUser
  outsider: TestUser
}

async function castInOneOrganization(db: PGlite): Promise<Cast> {
  const owner = await createUser(db, 'owner@example.com')
  const admin = await createUser(db, 'admin@example.com')
  const member = await createUser(db, 'member@example.com')
  const viewer = await createUser(db, 'viewer@example.com')
  const outsider = await createUser(db, 'outsider@example.com')

  // `handle_new_user` gave every account its own organization; the owner's is the one under test.
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
  const orgId = org.rows[0]?.org_id
  if (!orgId) throw new Error('handle_new_user did not provision an organization')

  for (const [user, role] of [
    [admin, 'admin'],
    [member, 'member'],
    [viewer, 'viewer'],
  ] as const) {
    await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, $3)`, [orgId, user.id, role])
  }
  await db.query(
    `insert into public.invitations (org_id, email, role, token) values ($1, 'boss@example.com', 'owner', 'owner-invite-token'), ($1, 'new@example.com', 'member', 'member-invite-token')`,
    [orgId],
  )
  return { db, orgId, owner, admin, member, viewer, outsider }
}

const roleOf = async (c: Cast, user: TestUser): Promise<string | undefined> =>
  (await c.db.query<{ role: string }>(`select role from public.memberships where org_id = $1 and user_id = $2`, [c.orgId, user.id]))
    .rows[0]?.role

/** How `createOrg` provisions: one SECURITY DEFINER call that writes past every policy. */
const PROVISION = `select public.provision_org($1, $2, $3)`

const ownedSlugs = async (c: Cast, user: TestUser): Promise<string[]> =>
  (
    await c.db.query<{ slug: string }>(
      `select o.slug from public.organizations o join public.memberships m on m.org_id = o.id where m.user_id = $1 and m.role = 'owner'`,
      [user.id],
    )
  ).rows.map((r) => r.slug)

describe('the holes, as they were through 0016', () => {
  let c: Cast
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase({ through: '0016_broker_core.sql' }))
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  // These two prove the tests below can see the defect at all (a suite that
  // has never been red has only shown it can be green — ROADMAP lessons).
  it('an admin could promote themselves to owner through the API', async () => {
    const res = await asUser(c.db, c.admin, () =>
      attempt(c.db, `update public.memberships set role = 'owner' where org_id = $1 and user_id = $2`, [c.orgId, c.admin.id]),
    )
    expect(res).toEqual({ ok: true, rows: 1 })
    expect(await roleOf(c, c.admin)).toBe('owner')
  })

  it('a viewer could read pending invitation tokens through the API', async () => {
    const res = await asUser(c.db, c.viewer, () => c.db.query<{ token: string }>(`select token from public.invitations`))
    expect(res.rows.map((r) => r.token).sort()).toEqual(['member-invite-token', 'owner-invite-token'])
  })

  it('anyone holding the public anon key could create an organization owned by any user', async () => {
    const res = await asAnon(c.db, () => attempt(c.db, PROVISION, ['Planted', 'planted-org', c.outsider.id]))
    expect(res.ok).toBe(true)
    expect(await ownedSlugs(c, c.outsider)).toContain('planted-org')
  })
})

describe('tenancy tables after 0017 — written by the server only', () => {
  let c: Cast
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase())
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  it('an admin cannot promote themselves, add a member, or remove the owner', async () => {
    for (const sql of [
      [`update public.memberships set role = 'owner' where org_id = $1 and user_id = $2`, [c.orgId, c.admin.id]],
      [`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'owner')`, [c.orgId, c.outsider.id]],
      [`delete from public.memberships where org_id = $1 and user_id = $2`, [c.orgId, c.owner.id]],
    ] as const) {
      const res = await asUser(c.db, c.admin, () => attempt(c.db, sql[0], [...sql[1]]))
      expect(res.ok, sql[0]).toBe(false)
    }
    expect(await roleOf(c, c.admin)).toBe('admin')
    expect(await roleOf(c, c.owner)).toBe('owner')
    expect(await roleOf(c, c.outsider)).toBeUndefined()
  })

  it('the owner cannot write the roster through the API either — only the server does', async () => {
    const res = await asUser(c.db, c.owner, () =>
      attempt(c.db, `update public.memberships set role = 'viewer' where org_id = $1 and user_id = $2`, [c.orgId, c.member.id]),
    )
    expect(res.ok).toBe(false)
  })

  it('no signed-in user can read or create invitations through the API — the token is a capability', async () => {
    for (const user of [c.owner, c.admin, c.member, c.viewer, c.outsider]) {
      const read = await asUser(c.db, user, () => attempt(c.db, `select token from public.invitations`))
      expect(read.ok, user.email).toBe(false)
    }
    const create = await asUser(c.db, c.admin, () =>
      attempt(c.db, `insert into public.invitations (org_id, email, role, token) values ($1, 'x@example.com', 'owner', 'forged')`, [c.orgId]),
    )
    expect(create.ok).toBe(false)
  })

  it('an admin cannot rename the organization through the API', async () => {
    const res = await asUser(c.db, c.admin, () => attempt(c.db, `update public.organizations set name = 'Taken' where id = $1`, [c.orgId]))
    expect(res.ok).toBe(false)
  })

  it('members still read their own roster and organization; an outsider reads neither', async () => {
    const roster = await asUser(c.db, c.viewer, () =>
      c.db.query<{ n: number }>(`select count(*)::int as n from public.memberships where org_id = $1`, [c.orgId]),
    )
    expect(roster.rows[0]?.n).toBe(4)
    const org = await asUser(c.db, c.viewer, () => c.db.query(`select id from public.organizations where id = $1`, [c.orgId]))
    expect(org.rows).toHaveLength(1)

    const theirs = await asUser(c.db, c.outsider, () =>
      c.db.query<{ n: number }>(`select count(*)::int as n from public.memberships where org_id = $1`, [c.orgId]),
    )
    expect(theirs.rows[0]?.n).toBe(0)
    const theirOrg = await asUser(c.db, c.outsider, () => c.db.query(`select id from public.organizations where id = $1`, [c.orgId]))
    expect(theirOrg.rows).toHaveLength(0)
  })

  it('keeps the last owner even against the service role', async () => {
    const res = await asServiceRole(c.db, () =>
      attempt(c.db, `delete from public.memberships where org_id = $1 and user_id = $2`, [c.orgId, c.owner.id]),
    )
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/at least one owner/)
  })

  it('lets no client role provision an organization — neither the anon key nor a session', async () => {
    const asAnyone = await asAnon(c.db, () => attempt(c.db, PROVISION, ['Planted', 'planted-org', c.outsider.id]))
    const asMember = await asUser(c.db, c.member, () => attempt(c.db, PROVISION, ['Mine', 'member-made', c.member.id]))
    for (const res of [asAnyone, asMember]) {
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe('42501') // insufficient_privilege
    }
    expect(await ownedSlugs(c, c.outsider)).not.toContain('planted-org')
  })

  it('the server provisions, and a taken slug is a unique violation it can name', async () => {
    const made = await asServiceRole(c.db, () => attempt(c.db, PROVISION, ['Second', 'second-org', c.owner.id]))
    expect(made.ok).toBe(true)
    expect(await ownedSlugs(c, c.owner)).toContain('second-org')

    // `createOrg` maps 23505 to «that handle is taken» instead of checking first and racing
    const again = await asServiceRole(c.db, () => attempt(c.db, PROVISION, ['Copy', 'second-org', c.member.id]))
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.code).toBe('23505')
  })
})

describe('broker tables (0016) — engines are administered, runs are org-private', () => {
  let c: Cast
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase())
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  const connect = (user: TestUser, url: string) =>
    asUser(c.db, user, () =>
      attempt(
        c.db,
        `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext) values ($1, 'make', $2, 'v2.k.sealed')`,
        [c.orgId, url],
      ),
    )

  it('a viewer and a member cannot connect an engine; an admin can', async () => {
    expect((await connect(c.viewer, 'https://eu1.make.com')).ok).toBe(false)
    expect((await connect(c.member, 'https://eu1.make.com')).ok).toBe(false)
    expect(await connect(c.admin, 'https://eu1.make.com')).toEqual({ ok: true, rows: 1 })
  })

  it('another organization sees none of it', async () => {
    const res = await asUser(c.db, c.outsider, () =>
      c.db.query<{ n: number }>(`select count(*)::int as n from public.engine_connections where org_id = $1`, [c.orgId]),
    )
    expect(res.rows[0]?.n).toBe(0)
  })

  it('refuses an address that is not http(s) even from an administrator', async () => {
    expect((await connect(c.admin, 'ftp://eu2.make.com')).ok).toBe(false)
  })
})

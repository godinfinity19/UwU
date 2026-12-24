import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * An organization keeps at least one owner while it stands (`guard_last_owner`, 0013), and goes with its owners when
 * it is deleted itself (0038, W-228). The organization's deletion takes its memberships by cascade, and the guard
 * counted that as its last owner leaving, so an organization with an owner could not be deleted at all.
 */

/** `raise exception` without a code: the guard's refusal. */
const RAISED = 'P0001'

let db: PGlite
let owner: TestUser
let partner: TestUser
let member: TestUser

/** The organization `handle_new_user` made for a person when they signed up, which they own alone. */
async function ownOrganizationOf(user: TestUser): Promise<string> {
  const { rows } = await db.query<{ id: string }>(`select id from public.organizations where created_by = $1`, [user.id])
  if (rows.length !== 1 || !rows[0]) throw new Error(`expected one organization made by ${user.email}`)
  return rows[0].id
}

const count = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`, params)).rows[0]?.n)

describe('the last owner of an organization', () => {
  beforeAll(async () => {
    db = await freshDatabase()
    owner = await createUser(db, 'owner@shop.example.com', 'Owner')
    partner = await createUser(db, 'partner@shop.example.com', 'Partner')
    member = await createUser(db, 'member@shop.example.com', 'Member')
  }, 60_000)
  afterAll(async () => db.close())

  it('goes with the organization when the organization itself is deleted, with every owner it has', async () => {
    const org = await ownOrganizationOf(owner)
    await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, [
      org,
      partner.id,
      member.id,
    ])
    // The two rows every organization holds in a table that refuses its deletion (0013 §6), as erase_account takes them
    await db.query('delete from public.settings where org_id = $1', [org])
    await db.query('delete from public.content_profile where org_id = $1', [org])
    expect(await asServiceRole(db, () => attempt(db, 'delete from public.organizations where id = $1', [org]))).toEqual({
      ok: true,
      rows: 1,
    })
    expect(await count('public.memberships where org_id = $1', [org])).toBe(0)
  })

  it('stays while the organization stands: the last owner can neither leave nor be made anything else', async () => {
    const org = await ownOrganizationOf(partner)
    expect(
      await asServiceRole(db, () =>
        attempt(db, 'delete from public.memberships where org_id = $1 and user_id = $2', [org, partner.id]),
      ),
    ).toMatchObject({ ok: false, code: RAISED })
    expect(
      await asServiceRole(db, () =>
        attempt(db, `update public.memberships set role = 'admin' where org_id = $1 and user_id = $2`, [org, partner.id]),
      ),
    ).toMatchObject({ ok: false, code: RAISED })
    expect(await count(`public.memberships where org_id = $1 and role = 'owner'`, [org])).toBe(1)
  })

  it('lets an owner leave while another owner stays', async () => {
    const org = await ownOrganizationOf(partner)
    await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'owner')`, [org, member.id])
    expect(
      await asServiceRole(db, () =>
        attempt(db, 'delete from public.memberships where org_id = $1 and user_id = $2', [org, member.id]),
      ),
    ).toEqual({ ok: true, rows: 1 })
  })

  // What becomes of an organization whose last owner deletes their account is the owner's product decision (W-228's
  // second half); until then the account's deletion is refused while the organization stands.
  it('keeps the last owner’s account while their organization stands', async () => {
    const org = await ownOrganizationOf(member)
    expect(await attempt(db, 'delete from auth.users where id = $1', [member.id])).toMatchObject({ ok: false, code: RAISED })
    expect(await count('public.organizations where id = $1', [org])).toBe(1)
    expect(await count('auth.users where id = $1', [member.id])).toBe(1)
  })
})

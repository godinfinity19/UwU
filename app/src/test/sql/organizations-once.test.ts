import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * A new organization is made once for each request (migration 0037, W-246). The create dialog makes a key when it
 * opens and sends it with every press, and `provision_org` answers a key it has seen from the same person with the
 * organization it made, so a press again after an answer that was lost chooses that organization: before, a name
 * with no Latin letter got a second organization, and any other name was told its slug was taken.
 */

const KEYED = 'select public.provision_org($1, $2, $3, $4) as id'
const UNKEYED = 'select public.provision_org($1, $2, $3) as id'
const KEY = '66666666-6666-4666-8666-666666666666'
const ANOTHER_KEY = '77777777-7777-4777-8777-777777777777'

let db: PGlite
let owner: TestUser
let stranger: TestUser

/** The server's call, as `createOrg` makes it, answered with the organization's id or the error's SQLSTATE. */
async function provision(sql: string, params: unknown[]): Promise<{ id: string } | { code: string | null }> {
  return asServiceRole(db, async () => {
    try {
      const { rows } = await db.query<{ id: string }>(sql, params)
      return { id: rows[0]?.id ?? '' }
    } catch (error) {
      return { code: (error as { code?: string }).code ?? null }
    }
  })
}

const count = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`, params)).rows[0]?.n)

describe('provisioning an organization once for each request', () => {
  beforeAll(async () => {
    db = await freshDatabase()
    owner = await createUser(db, 'owner@shop.example.com', 'Owner')
    stranger = await createUser(db, 'stranger@other.example.com', 'Stranger')
  }, 60_000)
  afterAll(async () => db.close())

  it('answers a key it has seen with the organization it made, and makes no second one', async () => {
    const first = await provision(KEYED, ['Acme Studio', 'acme-studio', owner.id, KEY])
    const again = await provision(KEYED, ['Acme Studio', 'acme-studio', owner.id, KEY])
    expect(first).toEqual({ id: expect.any(String) })
    expect(again).toEqual(first)
    const id = 'id' in first ? first.id : ''
    expect(await count(`public.organizations where slug = $1`, ['acme-studio'])).toBe(1)
    expect(await count(`public.memberships where org_id = $1`, [id])).toBe(1)
    expect(await count(`public.settings where org_id = $1`, [id])).toBe(1)
  })

  it('answers the same key with the same organization whatever slug a press sent', async () => {
    const first = await provision(KEYED, ['متجر هشام', 'org-1a2b3c4d', owner.id, ANOTHER_KEY])
    expect(await provision(KEYED, ['متجر هشام', 'org-5e6f7a8b', owner.id, ANOTHER_KEY])).toEqual(first)
    expect(await count(`public.organizations where name = $1`, ['متجر هشام'])).toBe(1)
  })

  it('refuses a key it has seen when it asks for another name, and makes nothing', async () => {
    expect(await provision(KEYED, ['Acme Renamed', 'acme-renamed', owner.id, KEY])).toEqual({ code: '22023' })
    expect(await count(`public.organizations where name = $1 or slug = $2`, ['Acme Renamed', 'acme-renamed'])).toBe(0)
  })

  it('still tells a taken slug to another request, as a unique violation', async () => {
    expect(await provision(KEYED, ['Acme Again', 'acme-studio', owner.id, crypto.randomUUID()])).toEqual({ code: '23505' })
  })

  it('never answers one person with an organization another person made under the same key', async () => {
    const mine = await provision(KEYED, ['Mine', 'mine-org', owner.id, '88888888-8888-4888-8888-888888888888'])
    const theirs = await provision(KEYED, ['Theirs', 'theirs-org', stranger.id, '88888888-8888-4888-8888-888888888888'])
    expect(theirs).toEqual({ id: expect.any(String) })
    expect(theirs).not.toEqual(mine)
    expect(await provision(KEYED, ['Theirs', 'theirs-org', stranger.id, '88888888-8888-4888-8888-888888888888'])).toEqual(theirs)
    expect(await provision(KEYED, ['Mine', 'mine-org', owner.id, '88888888-8888-4888-8888-888888888888'])).toEqual(mine)
    expect(await provision(KEYED, ['Theirs', 'mine-org', stranger.id, '99999999-9999-4999-8999-999999999999'])).toEqual({ code: '23505' })
  })

  it('refuses a call without a key or a person rather than make an organization nothing can find again', async () => {
    expect(await provision(KEYED, ['No Key', 'no-key-org', owner.id, null])).toEqual({ code: '22004' })
    expect(await provision(KEYED, ['No Key', 'no-key-org', null, crypto.randomUUID()])).toEqual({ code: '22004' })
    expect(await count(`public.organizations where slug = $1`, ['no-key-org'])).toBe(0)
  })

  it('keeps the door without a key working for the code deployed before it', async () => {
    expect(await provision(UNKEYED, ['Older Page', 'older-page', owner.id])).toEqual({ id: expect.any(String) })
  })

  it('is the server’s alone: a signed-in person and the anonymous key may not call it', async () => {
    const asPerson = await asUser(db, owner, () => attempt(db, KEYED, ['Planted', 'planted-org', owner.id, crypto.randomUUID()]))
    const asAnyone = await asAnon(db, () => attempt(db, KEYED, ['Planted', 'planted-org', owner.id, crypto.randomUUID()]))
    for (const res of [asPerson, asAnyone]) expect(res).toMatchObject({ ok: false, code: '42501' })
    expect(await count(`public.organizations where slug = $1`, ['planted-org'])).toBe(0)
  })
})

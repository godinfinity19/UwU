import { randomUUID } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { TIER_ORDER } from '@/lib/entitlements/tiers'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'

/**
 * What an organization has installed under which grant (migration 0052, W-222 (e)), as Postgres decides it. Admission
 * decides from the installs it read, so an install is written only while they are still the ones it read: the caller
 * hands their version, and the door refuses when it moved. A removal keeps the row. PGlite is one connection, so a race
 * is shown here as two decisions made from one version; twenty sessions at once are in `scripts/sql-race`.
 */

const DENIED = '42501'
const REFUSED_BY_A_CHECK = '23514'

let db: PGlite
let orgs = 0

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

type Asked = {
  readonly org: string
  readonly seen: number | null
  readonly id?: string
  readonly product?: string
  readonly grant?: string
  readonly tier?: string | null
  readonly units?: number
}

const INSTALL = 'select public.product_install($1, $2, $3, $4, $5, $6, $7) as verdict'
const paramsOf = ({ org, seen, id = randomUUID(), product = 'daily-report', grant = `grant-${org}`, tier = 'medium', units = 3 }: Asked) => [
  id,
  org,
  seen,
  product,
  grant,
  tier,
  units,
]

const verdictOf = async (sql: string, params: unknown[]): Promise<string> => {
  const { rows } = await serve(() => db.query<{ verdict: string }>(sql, params))
  return rows[0]?.verdict ?? ''
}
const install = (asked: Asked): Promise<string> => verdictOf(INSTALL, paramsOf(asked))
const tryInstall = (asked: Asked) => serve(() => attempt(db, INSTALL, paramsOf(asked)))
const uninstall = (org: string, id: string): Promise<string> => verdictOf('select public.product_uninstall($1, $2) as verdict', [org, id])

type Kept = { id: string; product: string; revision: number; removed: boolean }
const kept = async (org: string): Promise<Kept[]> =>
  (
    await serve(() =>
      db.query<Kept>(
        `select id, product, revision::int as revision, removed_at is not null as removed from public.product_installs where org_id = $1 order by installed_at, id`,
        [org],
      ),
    )
  ).rows

const grantTo = (org: string, grant = `grant-${org}`, kind = 'granted') =>
  serve(() =>
    db.query(`insert into public.grant_events (org_id, key, grant_id, kind, body) values ($1, $2, $3, $4, '{"source": "test"}')`, [
      org,
      randomUUID(),
      grant,
      kind,
    ]),
  )

/** An organization nobody has joined, with a grant of its own unless told otherwise. */
async function organization({ granted = true }: { granted?: boolean } = {}): Promise<string> {
  const { rows } = await db.query<{ id: string }>(`insert into public.organizations (name, slug) values ('Shop', $1) returning id`, [
    `shop-${++orgs}`,
  ])
  const org = rows[0]?.id ?? ''
  if (granted) await grantTo(org)
  return org
}

beforeAll(async () => {
  db = await freshDatabase()
}, 60_000)
afterAll(async () => db.close())

describe('an install written from the installs its decision was made from', () => {
  it('is kept with the grant it draws on, its tier and its units, and moves the version', async () => {
    const org = await organization()
    const id = randomUUID()
    expect(await install({ org, seen: 0, id })).toBe('installed')
    const { rows } = await serve(() =>
      db.query(`select id, org_id, product, grant_id, tier, units, revision::int as revision, removed_at from public.product_installs where org_id = $1`, [org]),
    )
    expect(rows).toEqual([
      { id, org_id: org, product: 'daily-report', grant_id: `grant-${org}`, tier: 'medium', units: 3, revision: 1, removed_at: null },
    ])
  })

  it('lets one of two decisions made from the same installs through, and the other once it is made again', async () => {
    const org = await organization()
    expect(await install({ org, seen: 0, product: 'daily-report' })).toBe('installed')
    const second = { org, seen: 0, product: 'content-repost', tier: 'high', units: 9 }
    expect(await install(second)).toBe('stale')
    expect((await kept(org)).map((row) => row.product)).toEqual(['daily-report'])
    expect(await install({ ...second, seen: 1 })).toBe('installed')
    expect((await kept(org)).map((row) => [row.product, row.revision])).toEqual([
      ['daily-report', 1],
      ['content-repost', 2],
    ])
  })

  it('refuses a version ahead of the installs, and none at all', async () => {
    const org = await organization()
    expect(await install({ org, seen: 1 })).toBe('stale')
    expect(await install({ org, seen: null })).toBe('stale')
    expect(await kept(org)).toEqual([])
  })

  it('counts each organization’s writes apart', async () => {
    const [one, other] = [await organization(), await organization()]
    expect(await install({ org: one, seen: 0 })).toBe('installed')
    expect(await install({ org: other, seen: 0 })).toBe('installed')
    expect(await install({ org: one, seen: 1 })).toBe('installed')
  })

  it('answers a press sent again as the one install it is, though the installs have moved since', async () => {
    const org = await organization()
    const press = { org, seen: 0, id: randomUUID() }
    expect(await install(press)).toBe('installed')
    expect(await install({ org, seen: 1 })).toBe('installed')
    expect(await install(press)).toBe('installed')
    expect(await kept(org)).toHaveLength(2)
  })

  it('takes an id once: not for another product, another organization, or an install since removed', async () => {
    const [org, other] = [await organization(), await organization()]
    const id = randomUUID()
    await install({ org, seen: 0, id })
    expect(await install({ org, seen: 1, id, product: 'lead-capture' })).toBe('taken')
    expect(await install({ org: other, seen: 0, id })).toBe('taken')
    await uninstall(org, id)
    expect(await install({ org, seen: 2, id })).toBe('taken')
    expect(await kept(other)).toEqual([])
  })

  it('draws only on a grant that organization was given', async () => {
    const [org, other] = [await organization({ granted: false }), await organization()]
    expect(await install({ org, seen: 0, grant: 'grant-nobody-gave' })).toBe('ungranted')
    expect(await install({ org, seen: 0, grant: `grant-${other}` })).toBe('ungranted')
    await grantTo(org, 'grant-only-revoked', 'revoked')
    expect(await install({ org, seen: 0, grant: 'grant-only-revoked' })).toBe('ungranted')
    expect(await kept(org)).toEqual([])
  })
})

describe('an install removed', () => {
  it('keeps its row, says when, and moves the version, so a decision made before it is made again', async () => {
    const org = await organization()
    const id = randomUUID()
    await install({ org, seen: 0, id })
    expect(await uninstall(org, id)).toBe('removed')
    expect(await kept(org)).toEqual([{ id, product: 'daily-report', revision: 2, removed: true }])
    expect(await install({ org, seen: 1 })).toBe('stale')
    expect(await install({ org, seen: 2 })).toBe('installed')
  })

  it('is removed once: asked again it says so, and neither its time nor the version moves', async () => {
    const org = await organization()
    const id = randomUUID()
    await install({ org, seen: 0, id })
    await uninstall(org, id)
    const removedAt = async () =>
      (await serve(() => db.query<{ at: string }>('select removed_at::text as at from public.product_installs where id = $1', [id]))).rows[0]?.at
    const first = await removedAt()
    expect(await uninstall(org, id)).toBe('removed')
    expect(await removedAt()).toBe(first)
    expect(await kept(org)).toEqual([{ id, product: 'daily-report', revision: 2, removed: true }])
  })

  it('is missing for an organization that never had it, which changes nothing', async () => {
    const [org, other] = [await organization(), await organization()]
    const id = randomUUID()
    await install({ org, seen: 0, id })
    expect(await uninstall(other, id)).toBe('missing')
    expect(await uninstall(org, randomUUID())).toBe('missing')
    expect((await kept(org)).map((row) => row.removed)).toEqual([false])
  })
})

describe('what an install may hold', () => {
  it('is whole units under a tier the company ranks', async () => {
    const org = await organization()
    for (const [seen, tier] of TIER_ORDER.entries()) expect(await install({ org, seen, tier, units: 1 }), tier).toBe('installed')
    const seen = TIER_ORDER.length
    for (const wrong of [{ tier: 'premium' }, { units: 0 }, { units: -1 }, { units: 1001 }]) {
      expect(await tryInstall({ org, seen, ...wrong }), JSON.stringify(wrong)).toMatchObject({ ok: false, code: REFUSED_BY_A_CHECK })
    }
  })

  it('is no units under no tier, for a product its grant names', async () => {
    const org = await organization()
    expect(await install({ org, seen: 0, tier: null, units: 0 })).toBe('installed')
    expect(await tryInstall({ org, seen: 1, tier: null, units: 3 })).toMatchObject({ ok: false, code: REFUSED_BY_A_CHECK })
  })
})

describe('who holds the installs', () => {
  it('is the server, which reads them and writes them through the doors alone', async () => {
    const org = await organization()
    await install({ org, seen: 0 })
    const byHand = [
      `insert into public.product_installs (id, org_id, product, grant_id, units, revision) values (gen_random_uuid(), '${org}', 'p', 'g', 0, 9)`,
      `update public.product_installs set units = 1 where org_id = '${org}'`,
      `delete from public.product_installs where org_id = '${org}'`,
    ]
    for (const sql of byHand) expect(await serve(() => attempt(db, sql)), sql).toMatchObject({ ok: false, code: DENIED })
  })

  it('is no page and no visitor: neither the rows nor the doors', async () => {
    const user: TestUser = await createUser(db, 'installs@example.com')
    const org = await organization()
    for (const as of [<T>(fn: () => Promise<T>) => asUser(db, user, fn), <T>(fn: () => Promise<T>) => asAnon(db, fn)]) {
      expect(await as(() => attempt(db, 'select * from public.product_installs'))).toMatchObject({ ok: false, code: DENIED })
      expect(await as(() => attempt(db, INSTALL, paramsOf({ org, seen: 0 })))).toMatchObject({ ok: false, code: DENIED })
      expect(await as(() => attempt(db, 'select public.product_uninstall($1, $2)', [org, randomUUID()]))).toMatchObject({ ok: false, code: DENIED })
    }
  })
})

describe('an organization erased', () => {
  const erase = (org: string) => attempt(db, 'delete from public.organizations where id = $1', [org])

  it('is held by the grant its installs draw on, and takes them with it once nothing holds it', async () => {
    const org = await organization()
    await install({ org, seen: 0 })
    expect(await erase(org)).toMatchObject({ ok: false, code: '23001' })
    expect(await kept(org)).toHaveLength(1)
    // what the owner decides for such an organization is not written yet (PRD-61): its grants are let go of by hand here
    await db.query('delete from public.grant_events where org_id = $1', [org])
    expect(await erase(org)).toEqual({ ok: true, rows: 1 })
    expect(await kept(org)).toEqual([])
  })
})

describe('the migration', () => {
  it('runs again over its own work, and keeps every install and every guard', async () => {
    const org = await organization()
    await install({ org, seen: 0 })
    await db.exec(readMigration('0052_product_installs.sql'))
    expect(await kept(org)).toHaveLength(1)
    expect(await install({ org, seen: 0 })).toBe('stale')
    expect(await serve(() => attempt(db, 'delete from public.product_installs'))).toMatchObject({ ok: false, code: DENIED })
  })

  it('waits for the record of grants', async () => {
    const bare = await freshDatabase({ through: '0033_ops_journal.sql' })
    await expect(bare.exec(readMigration('0052_product_installs.sql'))).rejects.toMatchObject({ code: '55000' })
    await bare.close()
  }, 60_000)

  it('is undone by the statements its header names', async () => {
    const undone = await freshDatabase()
    const undo = readMigration('0052_product_installs.sql').match(/^-- {3}(drop .+;)$/gm)?.map((line) => line.slice(3)) ?? []
    expect(undo).toHaveLength(3)
    for (const statement of undo) await undone.exec(statement)
    const { rows } = await undone.query(`select 1 from pg_class where relname like 'product_install%'`)
    expect(rows).toEqual([])
    await undone.exec(readMigration('0052_product_installs.sql'))
    await undone.close()
  }, 60_000)
})

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { answered, started, taken, tooSoon, type ExportChange } from '@/lib/portability/transitions'
import type { PortabilityExportRow } from '@/types/db'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type Attempt, type TestUser } from './harness'

/**
 * A person's grant to export their own videos from Google, and the exports made under it (migration 0049), as Postgres
 * itself decides it: no client role reaches either table, one export runs at a time per grant whoever asks, and a
 * grant stands on its own, apart from the YouTube connection.
 */

const DENIED = { ok: false, code: '42501' }
const TWICE = { ok: false, code: '23505' }
const REFUSED = { ok: false, code: '23514' }
const NO_PARENT = { ok: false, code: '23503' }

const SEALED = 'v2.k1.iv.tag.data'
const CHANNEL = 'UC' + 'a'.repeat(22)
const TABLES = ['portability_grants', 'portability_exports'] as const

const GRANT = `insert into public.portability_grants (org_id, channel_id, granted_by, token_ciphertext, token_expires_at, refresh_ciphertext, grant_ends_at)
  values ($1, $2, $3, '${SEALED}', now() + interval '1 hour', '${SEALED}', now() + interval '180 days') returning id`
const EXPORT = `insert into public.portability_exports (org_id, grant_id) values ($1, $2) returning id`

let db: PGlite
let owner: TestUser
let stranger: TestUser
let orgId: string
let otherOrgId: string
let grantId: string

async function idOf(sql: string, params: unknown[]): Promise<string> {
  const { rows } = await db.query<{ id: string }>(sql, params)
  if (!rows[0]) throw new Error('no row came back')
  return rows[0].id
}

const orgOf = (user: TestUser): Promise<string> => idOf('select org_id as id from public.memberships where user_id = $1', [user.id])
const server = (sql: string, params: unknown[] = []): Promise<Attempt> => asServiceRole(db, () => attempt(db, sql, params))
const ask = (): Promise<Attempt> => server(EXPORT, [orgId, grantId])
const change = (values: string): Promise<Attempt> => server(`update public.portability_exports set ${values} where grant_id = $1`, [grantId])
const count = async (table: string): Promise<number> => Number((await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0]?.n)

beforeAll(async () => {
  db = await freshDatabase()
  owner = await createUser(db, 'owner@example.com')
  stranger = await createUser(db, 'stranger@example.com')
  orgId = await orgOf(owner)
  otherOrgId = await orgOf(stranger)
}, 60_000)

beforeEach(async () => {
  await db.exec('delete from public.portability_grants')
  grantId = await asServiceRole(db, () => idOf(GRANT, [orgId, CHANNEL, owner.id]))
})

afterAll(() => db.close())

describe('a grant and its exports are the server’s alone (0049)', () => {
  it('no client role reads either table: not another organization’s member, not the owner, not the public key', async () => {
    await ask()
    for (const table of TABLES) {
      const read = () => attempt(db, `select * from public.${table}`)
      expect(await asUser(db, stranger, read), table).toMatchObject(DENIED)
      expect(await asUser(db, owner, read), table).toMatchObject(DENIED)
      expect(await asAnon(db, read), table).toMatchObject(DENIED)
    }
  })

  it('a read opened by mistake still shows a member nothing', async () => {
    await ask()
    for (const table of TABLES) {
      await db.exec(`grant select on public.${table} to authenticated`)
      const seen = await asUser(db, stranger, () => db.query(`select * from public.${table}`))
      const own = await asUser(db, owner, () => db.query(`select * from public.${table}`))
      await db.exec(`revoke select on public.${table} from authenticated`)
      expect([...seen.rows, ...own.rows], table).toEqual([])
    }
  })

  it('no member writes either table, the owner included', async () => {
    await ask()
    const writes: readonly [sql: string, params: unknown[]][] = [
      [GRANT, [orgId, 'UC' + 'b'.repeat(22), owner.id]],
      [EXPORT, [orgId, grantId]],
      ...TABLES.flatMap((table): [string, unknown[]][] => [
        [`update public.${table} set updated_at = now()`, []],
        [`delete from public.${table}`, []],
      ]),
    ]
    for (const [sql, params] of writes) expect(await asUser(db, owner, () => attempt(db, sql, params)), sql).toMatchObject(DENIED)
  })
})

describe('one export at a time under a grant (0049)', () => {
  it('two that ask at the same moment make one', async () => {
    const both = await asServiceRole(db, () => Promise.all([attempt(db, EXPORT, [orgId, grantId]), attempt(db, EXPORT, [orgId, grantId])]))
    expect(both.filter((one) => one.ok)).toHaveLength(1)
    expect(both.find((one) => !one.ok)).toMatchObject(TWICE)
    expect(await count('portability_exports')).toBe(1)
  })

  it('a second waits while Google prepares the first, and may follow one that ended', async () => {
    await ask()
    await change(`state = 'in-progress', job_id = 'job-1', job_at = now()`)
    expect(await ask()).toMatchObject(TWICE)
    for (const ended of [`state = 'failed'`, `state = 'cancelled'`, `state = 'complete', addresses_ciphertext = '${SEALED}', addresses_end_at = now()`]) {
      expect(await change(ended), ended).toMatchObject({ ok: true })
      expect(await ask(), ended).toMatchObject({ ok: true })
      await db.exec(`delete from public.portability_exports where state = 'asked'`)
    }
  })
})

describe('one worker at a time at a record (0049)', () => {
  it('a write moves the record’s version, so of two that read the same one only the first writes', async () => {
    await ask()
    const { rows } = await db.query<{ version: string }>('select updated_at::text as version from public.portability_exports where grant_id = $1', [grantId])
    const take = () => server('update public.portability_exports set held_until = now() where grant_id = $1 and updated_at = $2', [grantId, rows[0]?.version])
    expect(await take()).toMatchObject({ ok: true, rows: 1 })
    expect(await take()).toMatchObject({ ok: true, rows: 0 })
  })
})

describe('what a record may say (0049)', () => {
  it('an export is started again three times at most', async () => {
    await ask()
    expect(await change('tries = 3')).toMatchObject({ ok: true })
    expect(await change('tries = 4')).toMatchObject(REFUSED)
  })

  it('an export runs or is complete only with Google’s job, and holds addresses only while complete, with their end', async () => {
    await ask()
    const contradictions = [
      `state = 'paused'`,
      `state = 'in-progress'`,
      `state = 'in-progress', job_id = 'job-1'`,
      `state = 'complete', job_id = 'job-1', job_at = now()`,
      `state = 'complete', job_id = 'job-1', job_at = now(), addresses_ciphertext = '${SEALED}'`,
      `addresses_ciphertext = '${SEALED}', addresses_end_at = now()`,
      `state = 'in-progress', job_id = '', job_at = now()`,
    ]
    for (const values of contradictions) expect(await change(values), values).toMatchObject(REFUSED)
  })

  it('takes every record the server writes, from a start that was too soon to addresses renewed and lost', async () => {
    await ask()
    const now = Date.parse('2026-12-01T12:00:00.000Z')
    const sealed = { addresses_ciphertext: SEALED }
    const unsealed = { addresses_ciphertext: null }
    const steps: readonly ((row: PortabilityExportRow) => ExportChange)[] = [
      () => tooSoon(now, now),
      (row) => taken('start', row, now),
      (row) => started(row, 'job-1', now),
      (row) => ({ ...answered(row, { state: 'failed', urls: [] }, now), ...unsealed }),
      (row) => taken('retry', row, now),
      (row) => started(row, 'job-2', now),
      (row) => ({ ...answered(row, { state: 'in-progress', urls: [] }, now), ...unsealed }),
      (row) => ({ ...answered(row, { state: 'complete', urls: ['https://storage.googleapis.com/a'] }, now), ...sealed }),
      (row) => taken('renew', row, now),
      (row) => ({ ...answered(row, { state: 'cancelled', urls: [] }, now), ...unsealed }),
    ]
    for (const [at, change] of steps.entries()) {
      const { rows } = await db.query<PortabilityExportRow>('select * from public.portability_exports where grant_id = $1', [grantId])
      if (!rows[0]) throw new Error('the export is gone')
      const values = Object.entries(change(rows[0]))
      const set = values.map(([column], i) => `${column} = $${i + 2}`).join(', ')
      const written = await server(`update public.portability_exports set ${set} where grant_id = $1`, [grantId, ...values.map(([, value]) => value)])
      expect(written, `step ${at}`).toMatchObject({ ok: true })
    }
  })

  it('a grant is one per channel in an organization, and names a channel by its id', async () => {
    expect(await server(GRANT, [orgId, CHANNEL, owner.id])).toMatchObject(TWICE)
    expect(await server(GRANT, [otherOrgId, CHANNEL, stranger.id])).toMatchObject({ ok: true })
    expect(await server(GRANT, [orgId, '@a-handle', owner.id])).toMatchObject(REFUSED)
  })

  it('an export is never written under another organization’s grant', async () => {
    expect(await server(EXPORT, [otherOrgId, grantId])).toMatchObject(NO_PARENT)
  })
})

describe('what leaves with what (0049)', () => {
  it('removing the YouTube connection leaves the grant, and removing the grant leaves the connection', async () => {
    const connect = `insert into public.publishing_accounts (org_id, platform, external_id, token_ciphertext) values ($1, 'youtube', $2, '${SEALED}')`
    await server(connect, [orgId, CHANNEL])
    await server('delete from public.publishing_accounts where org_id = $1', [orgId])
    expect(await count('portability_grants')).toBe(1)

    await server(connect, [orgId, CHANNEL])
    await ask()
    await server('delete from public.portability_grants where id = $1', [grantId])
    expect(await count('portability_exports')).toBe(0)
    expect(await count('publishing_accounts')).toBe(1)
  })

  it('a grant goes with the person who gave it', async () => {
    const person = await createUser(db, 'editor@example.com')
    // the organization made at their sign-up keeps another owner, so nothing but the grant depends on them
    await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'owner')`, [await orgOf(person), owner.id])
    await db.query('update public.portability_grants set granted_by = $1', [person.id])
    expect(await attempt(db, 'delete from auth.users where id = $1', [person.id])).toMatchObject({ ok: true })
    expect(await count('portability_grants')).toBe(0)
  })
})

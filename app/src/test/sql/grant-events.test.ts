import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'

/**
 * The record of grant events (migration 0034, ADR-189), as Postgres decides it. The fold in `lib/entitlements` decides
 * rights from these rows; the database is the last guard that a delivery is recorded once, that a grant id is granted
 * once whatever the organization, and that nothing recorded is ever changed or erased, so a refund leaves a record.
 */

let db: PGlite
let user: TestUser
let orgId: string
let otherOrgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

const TEST_GRANT = { products: ['content-repost'], allowance: null, source: 'test', endsAt: null }

let keys = 0
const nextKey = (): string => `test-event-${++keys}`

/** One event as the server writes it: its key, its organization, its grant, its kind and the rest of it. */
function record(org: string, grant: string, kind: string, body: unknown, key = nextKey()) {
  return serve(() =>
    attempt(db, `insert into public.grant_events (key, org_id, grant_id, kind, body) values ($1, $2, $3, $4, $5::jsonb)`, [
      key,
      org,
      grant,
      kind,
      JSON.stringify(body),
    ]),
  )
}

async function orgOf(person: TestUser): Promise<string> {
  const res = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [person.id])
  return res.rows[0]?.org_id ?? ''
}

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'grants@example.com')
  orgId = await orgOf(user)
  otherOrgId = await orgOf(await createUser(db, 'other-grants@example.com'))
})

afterAll(async () => {
  await db.close()
})

describe('a grant event is recorded once and kept as it was', () => {
  it('records the server’s events and reads them back in the order they were recorded', async () => {
    expect(await record(orgId, 'grant-order', 'granted', TEST_GRANT, 'order-1')).toEqual({ ok: true, rows: 1 })
    expect(await record(orgId, 'grant-order', 'revoked', { reason: 'refund' }, 'order-2')).toEqual({ ok: true, rows: 1 })
    const rows = await serve(() =>
      db.query<{ key: string }>(`select key from public.grant_events where org_id = $1 and grant_id = 'grant-order' order by id`, [orgId]),
    )
    expect(rows.rows.map((row) => row.key)).toEqual(['order-1', 'order-2'])
  })

  it('records a key once, whatever the organization', async () => {
    expect((await record(orgId, 'grant-key', 'granted', TEST_GRANT, 'key-once')).ok).toBe(true)
    expect(await record(orgId, 'grant-key-2', 'granted', TEST_GRANT, 'key-once')).toMatchObject({ ok: false, code: '23505' })
    expect(await record(otherOrgId, 'grant-key-3', 'granted', TEST_GRANT, 'key-once')).toMatchObject({ ok: false, code: '23505' })
  })

  it('grants a grant id once, whatever the organization, and lets later events name it', async () => {
    expect((await record(orgId, 'grant-once', 'granted', TEST_GRANT)).ok).toBe(true)
    expect(await record(orgId, 'grant-once', 'granted', TEST_GRANT)).toMatchObject({ ok: false, code: '23505' })
    expect(await record(otherOrgId, 'grant-once', 'granted', TEST_GRANT)).toMatchObject({ ok: false, code: '23505' })
    const change = { from: 1_800_000_000_000, products: ['content-repost'], allowance: { ceiling: 'basic', units: 3 } }
    expect((await record(orgId, 'grant-once', 'changed', change)).ok).toBe(true)
    expect((await record(orgId, 'grant-once', 'changed', change)).ok).toBe(true)
    expect((await record(orgId, 'grant-once', 'revoked', { reason: 'withdrawn' })).ok).toBe(true)
  })

  it('grants only from the test source until a paid source is added', async () => {
    expect(await record(orgId, 'grant-paid', 'granted', { ...TEST_GRANT, source: 'paid' })).toMatchObject({ ok: false, code: '23514' })
    expect(await record(orgId, 'grant-nosource', 'granted', { products: [] })).toMatchObject({ ok: false, code: '23514' })
  })

  it('knows three kinds of event', async () => {
    expect(await record(orgId, 'grant-kind', 'renewed', {})).toMatchObject({ ok: false, code: '23514' })
  })

  it('bounds a key and a grant id to 1 to 200 characters', async () => {
    for (const [key, grant] of [
      ['', 'grant-bounds'],
      ['k'.repeat(201), 'grant-bounds'],
      [nextKey(), ''],
      [nextKey(), 'g'.repeat(201)],
    ] as const) {
      expect(await record(orgId, grant, 'revoked', { reason: 'refund' }, key)).toMatchObject({ ok: false, code: '23514' })
    }
    expect((await record(orgId, 'g'.repeat(200), 'revoked', { reason: 'refund' }, 'k'.repeat(200))).ok).toBe(true)
  })

  it('keeps an event’s body an object of at most 4 KiB', async () => {
    expect(await record(orgId, 'grant-body', 'revoked', ['refund'])).toMatchObject({ ok: false, code: '23514' })
    expect(await record(orgId, 'grant-body', 'revoked', { reason: 'refund', note: 'x'.repeat(4096) })).toMatchObject({
      ok: false,
      code: '23514',
    })
  })

  it('lets the server neither change nor erase an event', async () => {
    expect(await serve(() => attempt(db, `update public.grant_events set kind = 'revoked' where key = 'order-1'`))).toMatchObject({
      ok: false,
      code: '42501',
    })
    expect(await serve(() => attempt(db, `delete from public.grant_events where key = 'order-1'`))).toMatchObject({ ok: false, code: '42501' })
  })

  it('keeps an organization with grant events from being deleted', async () => {
    // Organizations with no member and no rows: an organization a person signed up into holds a row in tables that
    // refuse its deletion too (0013 §6, erased by name in 0038), so only a bare one shows which refusal is this table's.
    const bare = (slug: string) => attempt(db, `insert into public.organizations (name, slug) values ('Bare org', $1)`, [slug])
    const remove = (slug: string) => attempt(db, `delete from public.organizations where slug = $1`, [slug])
    expect((await bare('bare-without-events')).ok).toBe(true)
    expect(await remove('bare-without-events')).toEqual({ ok: true, rows: 1 })
    expect((await bare('bare-with-events')).ok).toBe(true)
    const { rows } = await db.query<{ id: string }>(`select id from public.organizations where slug = 'bare-with-events'`)
    expect((await record(rows[0]?.id ?? '', 'grant-bare', 'granted', TEST_GRANT)).ok).toBe(true)
    expect(await remove('bare-with-events')).toMatchObject({ ok: false, code: '23001' })
  })

  it('lets no client role read or write an event', async () => {
    for (const as of [<T>(fn: () => Promise<T>) => asUser(db, user, fn), <T>(fn: () => Promise<T>) => asAnon(db, fn)]) {
      expect(await as(() => attempt(db, `select * from public.grant_events`))).toMatchObject({ ok: false, code: '42501' })
      expect(
        await as(() =>
          attempt(db, `insert into public.grant_events (key, org_id, grant_id, kind, body) values ('client', $1, 'g', 'revoked', '{}')`, [
            orgId,
          ]),
        ),
      ).toMatchObject({ ok: false, code: '42501' })
    }
  })

  it('is created once: the migration run again keeps every event and every guard', async () => {
    const count = () => serve(() => db.query<{ n: number }>(`select count(*)::int as n from public.grant_events`))
    const before = await count()
    await db.exec(readMigration('0034_grant_events.sql'))
    expect((await count()).rows).toEqual(before.rows)
    expect(await record(orgId, 'grant-once', 'granted', TEST_GRANT)).toMatchObject({ ok: false, code: '23505' })
    expect(await serve(() => attempt(db, `delete from public.grant_events where key = 'order-1'`))).toMatchObject({ ok: false, code: '42501' })
  })
})

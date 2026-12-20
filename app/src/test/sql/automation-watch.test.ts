import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration } from './harness'

/**
 * Where the automation watch stopped reading (migration 0032, W-216), as Postgres decides it: one row, the server's
 * only, and the migration run twice changes nothing.
 */

const ID = '00000000-0000-4000-8000-000000000001'

let db: PGlite

beforeAll(async () => {
  db = await freshDatabase()
})

afterAll(async () => {
  await db.close()
})

describe('the automation watch', () => {
  it('keeps one row: a second one is refused', async () => {
    await asServiceRole(db, () => db.query(`insert into public.automation_watch (last_id) values ($1)`, [ID]))
    const second = await asServiceRole(db, () => attempt(db, `insert into public.automation_watch (id, last_id) values (2, $1)`, [ID]))
    expect(second).toMatchObject({ ok: false, code: '23514' })
  })

  it('is read and written by the server alone, never by a person or the anonymous key', async () => {
    const user = await createUser(db, 'watch@example.com')
    expect(await asUser(db, user, () => attempt(db, `select * from public.automation_watch`))).toMatchObject({ ok: false, code: '42501' })
    expect(await asAnon(db, () => attempt(db, `update public.automation_watch set last_id = $1`, [ID]))).toMatchObject({ ok: false, code: '42501' })
  })

  it('is created once: the migration run again keeps its row', async () => {
    await db.exec(readMigration('0032_automation_watch.sql'))
    const res = await db.query<{ n: number }>(`select count(*)::int as n from public.automation_watch`)
    expect(res.rows[0]?.n).toBe(1)
  })
})

import { describe, expect, it, vi } from 'vitest'

import { attempt, asServiceRole, createUser, freshDatabase, type ProjectDefaults } from './harness'

/** The harness itself: every suite here trusts that a database holds the migrations it asked for and nothing else. */

const BEFORE_REVIEW = '0044_ops_product_reports.sql'
const AT_REVIEW = '0045_ops_review.sql'

// a cold build is the whole of the migrations
vi.setConfig({ testTimeout: 60_000 })

type Database = Awaited<ReturnType<typeof freshDatabase>>
const one = async <T>(db: Database, sql: string): Promise<T | undefined> => (await db.query<{ answer: T }>(sql)).rows[0]?.answer
const hasReview = (db: Database) => one<boolean>(db, `select to_regproc('public.ops_review') is not null as answer`)
const users = (db: Database) => one<number>(db, `select count(*)::int as answer from auth.users`)

describe('a database of the migrations up to one', () => {
  // it once ran them all, and a test of the time before a migration read the time after it
  it('refuses a migration nobody wrote', async () => {
    await expect(freshDatabase({ through: '0044_no_such_file.sql' })).rejects.toThrow('no migration is named 0044_no_such_file.sql')
  })

  it('holds that migration and none after it, in whatever order they are asked for', async () => {
    for (const [through, review] of [
      [BEFORE_REVIEW, false],
      [AT_REVIEW, true],
      [BEFORE_REVIEW, false],
      [AT_REVIEW, true],
    ] as const) {
      const db = await freshDatabase({ through })
      expect(await hasReview(db), through).toBe(review)
      await db.close()
    }
  })

  it('is each test’s own: what one writes, or drops, no other sees', async () => {
    const first = await freshDatabase({ through: AT_REVIEW })
    await createUser(first, 'first@example.com')
    await first.exec('drop function public.ops_review(uuid, uuid, bigint, uuid, uuid[])')
    const second = await freshDatabase({ through: AT_REVIEW })
    expect([await users(second), await hasReview(second)]).toEqual([0, true])
    await createUser(second, 'second@example.com')
    expect([await users(first), await users(second)]).toEqual([1, 1])
    await first.close()
    await second.close()
  })

  it('keeps the two defaults apart: a table born under one is not read as born under the other', async () => {
    const granted = async (defaults: ProjectDefaults): Promise<boolean> => {
      const db = await freshDatabase({ defaults })
      await db.exec('create table public.born_now (id int)')
      const read = await asServiceRole(db, () => attempt(db, 'select * from public.born_now'))
      await db.close()
      return read.ok
    }
    expect([await granted('today'), await granted('announced'), await granted('today'), await granted('announced')]).toEqual([true, false, true, false])
  })
})

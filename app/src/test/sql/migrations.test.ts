import { describe, expect, it } from 'vitest'

import { freshDatabase, migrationFiles } from './harness'

/**
 * Numbers taken by the migrations of `claude/new-vision-rust` (0032 to 0048), which 0049 was numbered after so the two
 * never collide. Once that branch is in this one they are files here, this test fails on them twice over, and this
 * list goes.
 */
const ON_THE_RUST_BRANCH = Array.from({ length: 17 }, (_, i) => 32 + i)

/**
 * Every migration applies, in order, on a real Postgres with Supabase's
 * baseline — the check the owner's SQL editor used to be the first to run.
 */
describe('migrations', () => {
  it('are numbered without gaps or duplicates', () => {
    const files = migrationFiles().map((name) => Number(name.slice(0, 4)))
    const numbers = [...files, ...ON_THE_RUST_BRANCH].sort((a, b) => a - b)
    expect(numbers).toEqual(numbers.map((_, i) => i + 1))
  })

  it('apply cleanly in order', async () => {
    const db = await freshDatabase()
    const tables = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    )
    const names = tables.rows.map((r) => r.table_name)
    for (const table of ['organizations', 'memberships', 'invitations', 'engine_connections', 'workflow_runs']) {
      expect(names, table).toContain(table)
    }
    await db.close()
  }, 60_000)
})

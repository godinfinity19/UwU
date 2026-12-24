import { describe, expect, it } from 'vitest'

import { freshDatabase, migrationFiles } from './harness'

/**
 * Every migration applies, in order, on a real Postgres with Supabase's
 * baseline — the check the owner's SQL editor used to be the first to run.
 */
describe('migrations', () => {
  it('are numbered without gaps or duplicates', () => {
    const numbers = migrationFiles().map((name) => Number(name.slice(0, 4)))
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

import { describe, expect, it } from 'vitest'

import { freshDatabase, migrationFiles, readMigration, undoOf } from './harness'
import { shapeOf } from './shape'

/** The first migration applied to a database people are working in, with nobody to press a second button. */
const FIRST_ON_OUR_OWN_DATABASE = 54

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

/**
 * What every migration keeps since the database is our own and in use while it changes. Both ways it holds its tables
 * for as long as one transaction, or does nothing at all; and the way back is tried here before anybody needs it.
 */
describe.each(migrationFiles().filter((name) => Number(name.slice(0, 4)) >= FIRST_ON_OUR_OWN_DATABASE))('%s', (name) => {
  it('gives up on a lock that is not free within five seconds, with everybody queued behind it for no longer', () => {
    expect(readMigration(name)).toMatch(/^begin;\n\nset local lock_timeout = '5s';$/m)
    expect(undoOf(name)).toMatch(/^begin;\nset local lock_timeout = '5s';\n[\s\S]+;\ncommit;\n$/)
  })

  it('has nothing standing after its one commit, both ways: what stood there would hold its locks with no limit', () => {
    for (const sql of [readMigration(name), undoOf(name)]) {
      const statements = sql.replace(/--.*$/gm, '').trimEnd()
      expect(statements.match(/\bcommit\s*;/gi)).toHaveLength(1)
      expect(statements.endsWith('commit;')).toBe(true)
    }
  })

  // both defaults: what one project grants of itself would hide the same grant left behind by an undo
  it.each(['today', 'announced'] as const)('is undone whole by the statements its header names, and may be made again (%s)', async (defaults) => {
    const files = migrationFiles()
    const before = await freshDatabase({ through: files[files.indexOf(name) - 1], defaults })
    const db = await freshDatabase({ through: name, defaults })
    const made = await shapeOf(db)
    await db.exec(undoOf(name))
    expect(await shapeOf(db)).toEqual(await shapeOf(before))
    await db.exec(readMigration(name))
    expect(await shapeOf(db)).toEqual(made)
    await Promise.all([before.close(), db.close()])
  }, 60_000)
})

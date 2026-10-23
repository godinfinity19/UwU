import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { freshDatabase, migrationFiles } from './harness'

/**
 * The query the owner runs after pasting the migrations (`supabase/checks/after-0018.sql`)
 * has to say `true` only when they applied — and say `false` on the column that names
 * the one that did not. A check that cannot fail is not a check.
 */

const MIGRATIONS = new URL('../../../../supabase/migrations/', import.meta.url)
const CHECK = readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0018.sql', import.meta.url)), 'utf8')

type Verdict = Record<string, boolean>

async function verdictAfter(through?: string, skip: readonly string[] = []): Promise<Verdict> {
  const db = await freshDatabase({ through: skip.length ? '0014_roles_enforced.sql' : through })
  if (skip.length) {
    for (const name of migrationFiles().filter((file) => Number(file.slice(0, 4)) > 14 && !skip.includes(file))) {
      await db.exec(readFileSync(fileURLToPath(new URL(name, MIGRATIONS)), 'utf8'))
    }
  }
  const { rows } = await db.query<Verdict>(CHECK)
  await db.close()
  return rows[0] ?? {}
}

describe('the owner’s check after the migrations', () => {
  it('reads true in every column once 0016, 0017 and 0018 have run', async () => {
    const verdict = await verdictAfter()
    expect(Object.values(verdict)).toHaveLength(5)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('names 0017 and 0018 when only 0016 ran', async () => {
    expect(await verdictAfter('0016_broker_core.sql')).toEqual({
      '0016 broker tables': true,
      '0017 no client writes on organizations': false,
      '0017 only the server creates organizations': false,
      '0018 no client writes on the broker': false,
      '0018 clip-era tables closed': false,
    })
  }, 60_000)

  it('names 0018 when it is the one missing', async () => {
    const verdict = await verdictAfter('0017_tenancy_server_writes.sql')
    expect(verdict['0017 only the server creates organizations']).toBe(true)
    expect(verdict['0018 no client writes on the broker']).toBe(false)
    expect(verdict['0018 clip-era tables closed']).toBe(false)
  }, 60_000)

  it('does not need 0015 — the clip-era column — to pass', async () => {
    const verdict = await verdictAfter(undefined, ['0015_posts_options.sql'])
    expect(Object.values(verdict).every(Boolean)).toBe(true)
  }, 60_000)
})

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { freshDatabase, migrationFiles } from '../harness'

/**
 * The query the owner runs after pasting the migrations (`supabase/checks/after-*.sql`) has to say `true` only when they
 * applied, and `false` on the column that names the one that did not. A check that cannot fail is not a check, so each
 * file here runs its checks on databases where a part of the migration is missing.
 */
export type Verdict = Record<string, boolean>

/**
 * The last migration under which the doors of an order were the site's. 0061 gives them to the one program that holds
 * the provider's key, so a check from before it that names who calls them is asked of the journal as it was.
 */
export const BEFORE_THE_SENDER = '0060_ops_silent_hosts.sql'

const MIGRATIONS = new URL('../../../../../supabase/migrations/', import.meta.url)
const CHECK = readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0018.sql', import.meta.url)), 'utf8')

/** What the check after `0018` says of a database that holds the migrations through one, or all but those skipped. */
export async function verdictAfter(through?: string, skip: readonly string[] = []): Promise<Verdict> {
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

import type { PGlite } from '@electric-sql/pglite'
import { afterEach, describe, expect, it } from 'vitest'

import { createUser, freshDatabase, migrationFiles, readMigration } from './harness'
import { issueRelease } from './ops-release'

/**
 * The undo of migration 0054 as its header gives it, for whoever pastes it on the day it is needed (ISSUES §3 «Supabase
 * DDL»): it leaves the schema the migration found, all of it, and the migration may run again after it. That it is one
 * transaction, and that it waits for no table longer than the migration does, takes a second session:
 * `scripts/sql-race/ops-journal.sh`, Z.
 */

const MIGRATION = '0054_ops_releases_refused.sql'
const CHECK_VIOLATION = '23514'

const undo = readMigration(MIGRATION).match(/^-- Undo.*:\n((?:--   .*\n)+)/m)?.[1]?.replace(/^--   /gm, '') ?? ''

/** What the public schema holds, a line each: how it is made, who may use it and what is said of it. */
const SCHEMA = `
  select 'function ' || pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') || coalesce(obj_description(p.oid, 'pg_proc'), '') as line
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind <> 'a'
  union all
  select concat_ws(' ', 'table', c.relname, c.relkind, c.relrowsecurity, c.relacl, obj_description(c.oid, 'pg_class'))
    from pg_class c where c.relnamespace = 'public'::regnamespace
  union all
  select concat_ws(' ', 'column', a.attrelid::regclass, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull,
      pg_get_expr(d.adbin, d.adrelid), a.attacl, col_description(a.attrelid, a.attnum))
    from pg_attribute a join pg_class c on c.oid = a.attrelid
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
  union all
  select concat_ws(' ', 'constraint', c.conrelid::regclass, c.conname, pg_get_constraintdef(c.oid), c.convalidated, obj_description(c.oid, 'pg_constraint'))
    from pg_constraint c where c.connamespace = 'public'::regnamespace
  union all
  select 'index ' || pg_get_indexdef(i.indexrelid)
    from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace
  union all
  select concat_ws(' ', 'trigger', pg_get_triggerdef(t.oid), t.tgenabled)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
  union all
  select 'policy ' || p::text from pg_policies p where p.schemaname = 'public'
  order by 1`

const schemaOf = async (db: PGlite): Promise<string[]> => (await db.query<{ line: string }>(SCHEMA)).rows.map(({ line }) => line)

const releasesOf = async (db: PGlite): Promise<unknown[]> =>
  (await db.query(`select server_id, sequence, generation, manifest, signature, artifact, kept_at, ended, reported_at from public.ops_releases order by 1, 2`)).rows

let open: PGlite[] = []

afterEach(async () => {
  for (const db of open) await db.close()
  open = []
})

async function database(through: string): Promise<PGlite> {
  const db = await freshDatabase({ through })
  open.push(db)
  return db
}

/** A server the journal knows, with one release kept for it. */
async function withRelease(db: PGlite): Promise<string> {
  await createUser(db, 'undo@example.com')
  const made = await db.query<{ id: string }>(
    `insert into public.managed_servers (org_id, provider) select id, 'contabo' from public.organizations limit 1 returning id`,
  )
  const server = made.rows[0]?.id ?? ''
  await db.query(`select public.ops_adopt($1)`, [server])
  await issueRelease(db, server)
  return server
}

describe('the undo in the header of 0054', () => {
  it('leaves the schema 0054 found and every release, and 0054 may run again', async () => {
    const found = await schemaOf(await database(migrationFiles()[migrationFiles().indexOf(MIGRATION) - 1] ?? ''))
    const db = await database(MIGRATION)
    const made = await schemaOf(db)
    const server = await withRelease(db)
    await db.query(`update public.ops_releases set ended = 'healthy', reported_at = clock_timestamp() where server_id = $1`, [server])
    const releases = await releasesOf(db)

    await db.exec(undo)
    expect(await schemaOf(db)).toEqual(found)
    expect(await releasesOf(db)).toEqual(releases)

    await db.exec(readMigration(MIGRATION))
    expect(await schemaOf(db)).toEqual(made)
    expect(await releasesOf(db)).toEqual(releases)
  }, 120_000)

  it.each([
    ['refused', 'no_images'],
    ['customer_busy', null],
  ])('changes nothing while a release is kept as %s, which 0053 has no word for', async (ended, refusal) => {
    const db = await database(MIGRATION)
    const made = await schemaOf(db)
    await withRelease(db)
    await db.query(`update public.ops_releases set ended = $1, refusal = $2, reported_at = clock_timestamp()`, [ended, refusal])

    await expect(db.exec(undo)).rejects.toMatchObject({ code: CHECK_VIOLATION })
    await db.exec('rollback')

    expect(await schemaOf(db)).toEqual(made)
    expect((await db.query(`select ended, refusal from public.ops_releases`)).rows).toEqual([{ ended, refusal }])
  }, 60_000)
})

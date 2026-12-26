import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

import { attempt, createUser, freshDatabase, readMigration, undoOf } from './harness'
import { shapeOf } from './shape'

/**
 * One live install of a template on one connection for one organization (migration 0059), as Postgres itself decides
 * it: a second press of "set up" that reads before the first has written is refused, and the server takes the row that
 * is there (`clips-actions.ts`). A database that already holds two is not touched, and is told which.
 */

const MIGRATION = '0059_one_live_install.sql'
const THE_ONE_BEFORE = '0058_signup_never_refused.sql'
const UNIQUE_VIOLATION = '23505'

type Place = { readonly org: string; readonly connection: string; readonly second: string }

async function connections(db: PGlite): Promise<Place> {
  await createUser(db, 'owner@example.com')
  const { rows } = await db.query<{ org_id: string }>('select org_id from public.memberships limit 1')
  const org = rows[0]?.org_id ?? ''
  const connect = async (host: string): Promise<string> => {
    const made = await db.query<{ id: string }>(
      `insert into public.engine_connections (org_id, engine, label, base_url, api_key_ciphertext)
       values ($1, 'n8n', 'n8n', $2, 'sealed') returning id`,
      [org, host],
    )
    return made.rows[0]?.id ?? ''
  }
  return { org, connection: await connect('https://one.example.com'), second: await connect('https://two.example.com') }
}

const INSERT = `insert into public.workflow_installs (org_id, connection_id, template_id, template_version, status)
  values ($1, $2, $3, 1, $4) returning id`

async function install(db: PGlite, at: Place, status: string, template = 'content-repost', connection = at.connection): Promise<string> {
  const { rows } = await db.query<{ id: string }>(INSERT, [at.org, connection, template, status])
  return rows[0]?.id ?? ''
}

describe('one live install of a template on a connection (0059)', () => {
  it('refuses a second live one, whatever state the first is in', async () => {
    const db = await freshDatabase()
    const at = await connections(db)
    await install(db, at, 'installing')
    for (const status of ['installing', 'active', 'inactive', 'error']) {
      expect(await attempt(db, INSERT, [at.org, at.connection, 'content-repost', status])).toMatchObject({ ok: false, code: UNIQUE_VIOLATION })
    }
    await db.close()
  }, 60_000)

  it('takes a removed one beside the live one, another template, and another connection', async () => {
    const db = await freshDatabase()
    const at = await connections(db)
    await install(db, at, 'removed')
    await install(db, at, 'removed')
    await install(db, at, 'active')
    await install(db, at, 'active', 'another-template')
    await install(db, at, 'active', 'content-repost', at.second)
    const { rows } = await db.query('select id from public.workflow_installs')
    expect(rows).toHaveLength(5)
    await db.close()
  }, 60_000)
})

describe('0059 itself', () => {
  it('stops on a database that holds two live installs, naming them, and changes nothing', async () => {
    const db = await freshDatabase({ through: THE_ONE_BEFORE })
    const at = await connections(db)
    const twins = [await install(db, at, 'active'), await install(db, at, 'error')]
    const alone = await install(db, at, 'active', 'content-repost', at.second)
    const [shape, rows] = [await shapeOf(db), (await db.query('select * from public.workflow_installs order by id')).rows]

    const said = await db.exec(readMigration(MIGRATION)).then(
      () => '',
      (error: Error) => error.message,
    )
    await db.exec('rollback')

    for (const name of [...twins, at.connection, at.org, 'content-repost']) expect(said).toContain(name)
    expect(said).not.toContain(alone)
    expect(await shapeOf(db)).toEqual(shape)
    expect((await db.query('select * from public.workflow_installs order by id')).rows).toEqual(rows)
    await db.close()
  }, 60_000)

  it('gives advice for twins that leaves every run and automation on the one that stays', async () => {
    const db = await freshDatabase({ through: THE_ONE_BEFORE })
    const at = await connections(db)
    const kept = await install(db, at, 'active')
    const twin = await install(db, at, 'active')
    const made = async (sql: string, values: unknown[]): Promise<string> => (await db.query<{ id: string }>(sql, values)).rows[0]?.id ?? ''
    const account = await made(
      `insert into public.publishing_accounts (org_id, platform, external_id, token_ciphertext) values ($1, 'youtube', 'UC1', 'v2.k1.iv.tag.data') returning id`,
      [at.org],
    )
    const source = await made(
      `insert into public.source_channels (org_id, account_id, channel_id, uploads_playlist)
       values ($1, $2, 'UCaaaaaaaaaaaaaaaaaaaaaa', 'UUaaaa') returning id`,
      [at.org, account],
    )
    const automation = (on: string, format: string) =>
      db.query(
        `insert into public.automations (org_id, install_id, format, enabled, source_id, rights_at, rights_version)
         values ($1, $2, $3, true, $4, now(), 1)`,
        [at.org, on, format, source],
      )
    await automation(kept, 'stories')
    await automation(twin, 'stories')
    await automation(twin, 'clips')
    await db.query(
      `insert into public.workflow_runs (org_id, connection_id, install_id, engine_run_id, engine_workflow_id, status)
       values ($1, $2, $3, 'r-1', 'wf', 'succeeded')`,
      [at.org, at.connection, twin],
    )

    const advice = readMigration(MIGRATION).match(/^--   (begin|update|commit)\b.*;$/gm) ?? []
    const steps = advice.slice(0, advice.findIndex((line) => line.endsWith('commit;')) + 1)
    await db.exec(steps.join('\n').replace(/^--   /gm, '').replaceAll('<kept>', kept).replaceAll('<twin>', twin))
    await db.exec(readMigration(MIGRATION))

    const held = async (sql: string): Promise<unknown[]> => (await db.query(sql)).rows
    expect(await held('select install_id from public.workflow_runs')).toEqual([{ install_id: kept }])
    expect(await held('select install_id, format, enabled from public.automations order by enabled, format')).toEqual([
      // the kept one already had stories, one per install and format: the twin's stays behind, switched off
      { install_id: twin, format: 'stories', enabled: false },
      { install_id: kept, format: 'clips', enabled: true },
      { install_id: kept, format: 'stories', enabled: true },
    ])
    await db.close()
  }, 60_000)

  it('is one transaction that waits at most five seconds for the table', () => {
    const statements = readMigration(MIGRATION).replace(/^--.*\n/gm, '')
    expect(statements).toMatch(/^\s*begin;\n\nset local lock_timeout = '5s';\n/)
    expect(statements.match(/^commit;$/gm)).toHaveLength(1)
    expect(statements).toMatch(/\ncommit;\s*$/)
  })

  it('is undone by the statements the header names, and may be made again', async () => {
    const before = await freshDatabase({ through: THE_ONE_BEFORE })
    const db = await freshDatabase({ through: MIGRATION })
    const made = await shapeOf(db)
    await db.exec(readMigration(MIGRATION))
    expect(await shapeOf(db)).toEqual(made)

    const undo = undoOf(MIGRATION)
    expect(undo).toMatch(/^begin;\nset local lock_timeout = '5s';\n[\s\S]*\ncommit;\n$/)
    await db.exec(undo)
    expect(await shapeOf(db)).toEqual(await shapeOf(before))
    await db.exec(readMigration(MIGRATION))
    expect(await shapeOf(db)).toEqual(made)
    await Promise.all([before.close(), db.close()])
  }, 60_000)

  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0059.sql', import.meta.url)), 'utf8')
  const verdict = async (db: PGlite): Promise<unknown[]> => Object.values((await db.query<Record<string, unknown>>(check())).rows[0] ?? {})

  it('has a check that reads true once it has run, and names what is missing before', async () => {
    const [before, after] = await Promise.all([freshDatabase({ through: THE_ONE_BEFORE }), freshDatabase()])
    expect(await verdict(after)).toEqual([true, true])
    expect(await verdict(before)).toEqual([false, true])
    await Promise.all([before.close(), after.close()])
  }, 60_000)

  it.each([
    ['one that lets removed rows count', 'on public.workflow_installs (org_id, connection_id, template_id)'],
    ['one that forgets the template', "on public.workflow_installs (org_id, connection_id) where status <> 'removed'"],
  ])('has a check that is false for %s', async (_, on) => {
    const db = await freshDatabase()
    await db.exec(`drop index public.workflow_installs_once; create unique index workflow_installs_once ${on}`)
    expect(await verdict(db)).toEqual([false, true])
    await db.close()
  }, 60_000)
})

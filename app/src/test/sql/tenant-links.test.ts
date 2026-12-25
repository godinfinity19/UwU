import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { attempt, freshDatabase, readMigration } from './harness'

/**
 * A link between two rows stays inside one organization (migration 0056, W-333), as Postgres itself decides it: a run,
 * a publication or a job hangs from a parent of its own organization, whoever writes it. What a parent's deletion does
 * to its rows is what it did before, and the two checks the operator runs around the migration are proven here too.
 */

const MIGRATION = '0056_tenant_safe_links.sql'
const THE_ONE_BEFORE = '0055_vault_functions.sql'

/** The first product's tables, closed to every role since 0018: their links are as they were made. */
const FIRST_PRODUCT: readonly string[] = ['clips', 'idea_platforms', 'ideas', 'metrics', 'platform_accounts', 'posts', 'source_videos', 'sources']

/** One organization's rows: a parent for every link, and a row that hangs from it. */
type Rows = Readonly<
  Record<
    | 'org'
    | 'connection'
    | 'install'
    | 'run'
    | 'burn'
    | 'laterRun'
    | 'page'
    | 'channel'
    | 'source'
    | 'video'
    | 'automation'
    | 'job'
    | 'freeServer'
    | 'intent',
    string
  >
>

type Link = { readonly table: string; readonly column: string; readonly parent: keyof Rows }

/** Every link the migration ties, and the parent another organization would lend it: one its own rows do not name yet. */
const LINKS: readonly Link[] = [
  { table: 'automation_jobs', column: 'automation_id', parent: 'automation' },
  { table: 'automation_jobs', column: 'burn_run_id', parent: 'laterRun' },
  { table: 'automation_jobs', column: 'install_id', parent: 'install' },
  { table: 'automation_jobs', column: 'run_id', parent: 'laterRun' },
  { table: 'automation_jobs', column: 'video_row_id', parent: 'video' },
  { table: 'automations', column: 'install_id', parent: 'install' },
  { table: 'automations', column: 'source_id', parent: 'source' },
  { table: 'channel_videos', column: 'run_id', parent: 'laterRun' },
  { table: 'channel_videos', column: 'source_id', parent: 'source' },
  { table: 'clip_drafts', column: 'job_id', parent: 'job' },
  { table: 'clip_drafts', column: 'run_id', parent: 'burn' },
  { table: 'managed_servers', column: 'connection_id', parent: 'connection' },
  { table: 'ops_allocations', column: 'server_id', parent: 'freeServer' },
  { table: 'ops_dispatches', column: 'intent_id', parent: 'intent' },
  { table: 'publications', column: 'account_id', parent: 'page' },
  { table: 'publications', column: 'run_id', parent: 'laterRun' },
  { table: 'publishing_accounts', column: 'parent_id', parent: 'page' },
  { table: 'source_channels', column: 'account_id', parent: 'channel' },
  { table: 'workflow_installs', column: 'connection_id', parent: 'connection' },
  { table: 'workflow_runs', column: 'connection_id', parent: 'connection' },
  { table: 'workflow_runs', column: 'install_id', parent: 'install' },
]

/** The rows that outlive their parent, in an order that leaves each its turn: much of what hangs from one goes with it. */
const LETS_GO: readonly { readonly from: string; readonly parent: keyof Rows; readonly rows: readonly (readonly [table: string, column: string])[] }[] = [
  { from: 'workflow_runs', parent: 'burn', rows: [['automation_jobs', 'burn_run_id']] },
  { from: 'automation_jobs', parent: 'job', rows: [['clip_drafts', 'job_id']] },
  {
    from: 'workflow_runs',
    parent: 'run',
    rows: [
      ['automation_jobs', 'run_id'],
      ['channel_videos', 'run_id'],
    ],
  },
  { from: 'workflow_installs', parent: 'install', rows: [['workflow_runs', 'install_id']] },
  { from: 'engine_connections', parent: 'connection', rows: [['managed_servers', 'connection_id']] },
]

const SEALED = 'v2.k1.iv.tag.data'

/** An organization with a row in every table that has such a link. `mark`, one letter, keeps its keys its own. */
async function organization(db: PGlite, mark: string): Promise<Rows> {
  const add = async (table: string, row: Readonly<Record<string, unknown>>): Promise<string> => {
    const columns = Object.keys(row)
    const { rows } = await db.query<{ id?: unknown }>(
      `insert into public.${table} (${columns.join(', ')}) values (${columns.map((_, at) => `$${at + 1}`).join(', ')}) returning *`,
      Object.values(row),
    )
    return String(rows[0]?.id)
  }
  const org_id = await add('organizations', { name: `Tenant ${mark}`, slug: `tenant-${mark}` })

  const connection = await add('engine_connections', { org_id, engine: 'n8n', base_url: `https://${mark}.example.com`, api_key_ciphertext: SEALED })
  const install = await add('workflow_installs', { org_id, connection_id: connection, template_id: 'content-repost', template_version: 1 })
  const started = (name: string): Promise<string> =>
    add('workflow_runs', {
      org_id,
      connection_id: connection,
      install_id: install,
      engine_run_id: `${mark}-${name}`,
      engine_workflow_id: 'uwuContentRepost',
      status: 'running',
    })
  const run = await started('run')
  const burn = await started('burn')
  const laterRun = await started('later')

  const account = (platform: string, parent_id: string | null = null): Promise<string> =>
    add('publishing_accounts', { org_id, platform, external_id: `${platform}-${mark}`, parent_id, token_ciphertext: SEALED })
  const page = await account('facebook')
  await account('instagram', page)
  const channel = await account('youtube')
  const source = await add('source_channels', { org_id, account_id: channel, channel_id: `UC${mark.repeat(22)}`, uploads_playlist: `UU${mark.repeat(22)}` })
  const video = await add('channel_videos', {
    org_id,
    source_id: source,
    video_id: mark.repeat(11),
    published_at: '2026-12-01T10:00:00Z',
    list_key: `2026-12-01T10:00:00.000Z|${mark.repeat(11)}`,
    run_id: run,
  })

  const automation = await add('automations', { org_id, install_id: install, source_id: source, format: 'clips' })
  const job = await add('automation_jobs', { org_id, automation_id: automation, video_row_id: video, burn_run_id: burn })
  await add('automation_jobs', { org_id, trigger: 'manual', install_id: install, run_id: run, settings: { v: 1 }, step: 'make' })
  await add('clip_drafts', { org_id, run_id: laterRun, clip: 1, request: {}, job_id: job })
  await add('publications', { org_id, account_id: page, run_id: run, clip_number: 1 })

  const server = await add('managed_servers', { org_id, provider: 'contabo', connection_id: connection })
  const freeServer = await add('managed_servers', { org_id, provider: 'contabo' })
  await add('ops_allocations', { server_id: server, org_id })
  const intent = await add('ops_intents', { org_id, server_id: server, generation: 1, kind: 'create', attempt: 1, holder: 'test', leased_until: '2026-12-25T07:00:00Z' })

  return { org: org_id, connection, install, run, burn, laterRun, page, channel, source, video, automation, job, freeServer, intent }
}

/** Hangs a row of organization `$2` from the parent `$1`. What is written once and never moved is written anew. */
const hang = ({ table, column }: Link): string =>
  table.startsWith('ops_')
    ? `insert into public.${table} (${column}, org_id) values ($1, $2)`
    : `update public.${table} set ${column} = $1 where org_id = $2 and ${column} is not null`

type Key = { readonly table: string; readonly name: string; readonly rule: string }

/** Every key between two tables whose rows belong to an organization, in Postgres' own words, the first product's aside. */
async function linksOf(db: PGlite): Promise<readonly Key[]> {
  const { rows } = await db.query<Key>(
    `select child.relname as table, k.conname as name, pg_get_constraintdef(k.oid) as rule
       from pg_constraint k
       join pg_class child on child.oid = k.conrelid
      where k.contype = 'f' and k.connamespace = 'public'::regnamespace and child.relname <> all ($1)
        and exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'org_id')
        and exists (select 1 from pg_attribute a where a.attrelid = k.confrelid and a.attname = 'org_id')
      order by 1, 2`,
    [FIRST_PRODUCT],
  )
  return rows
}

/** What Postgres keeps of its keys and indexes, whole. */
async function shapeOf(db: PGlite): Promise<readonly unknown[]> {
  const { rows: keys } = await db.query(
    `select conrelid::regclass::text as table, conname, pg_get_constraintdef(oid) as rule, convalidated from pg_constraint
      where connamespace = 'public'::regnamespace order by 1, 2`,
  )
  const { rows: indexes } = await db.query(`select indexdef from pg_indexes where schemaname = 'public' order by 1`)
  return [keys, indexes]
}

describe('a link between two rows stays inside one organization (0056)', () => {
  let db: PGlite
  let ours: Rows
  let theirs: Rows

  beforeAll(async () => {
    db = await freshDatabase()
    ours = await organization(db, 'a')
    theirs = await organization(db, 'b')
  }, 60_000)

  afterAll(async () => {
    await db.close()
  })

  it.each(LINKS)('$table $column: refused another organization’s parent', async (link) => {
    const refused = await attempt(db, hang(link), [theirs[link.parent], ours.org])
    expect(refused).toMatchObject({ ok: false, code: '23503' })
    expect(refused).toHaveProperty('error', expect.stringContaining(`"${link.table}" violates foreign key constraint "${link.table}_`))
  })

  it.each(LINKS)('$table $column: taken under its own organization’s', async (link) => {
    await db.exec('begin')
    const taken = await attempt(db, hang(link), [ours[link.parent], ours.org])
    await db.exec('rollback')
    expect(taken).toMatchObject({ ok: true })
  })

  it('a row that outlives its parent lets go of it and stays its organization’s', async () => {
    await db.exec('begin')
    for (const { from, parent, rows } of LETS_GO) {
      const held = await Promise.all(
        rows.map(async ([table, column]) => {
          const found = await db.query<{ id: string }>(`select id from public.${table} where ${column} = $1`, [ours[parent]])
          return { table, column, ids: found.rows.map((row) => row.id) }
        }),
      )
      await db.query(`delete from public.${from} where id = $1`, [ours[parent]])
      for (const { table, column, ids } of held) {
        const { rows: left } = await db.query(`select org_id, ${column} as link from public.${table} where id = any ($1)`, [ids])
        expect(ids.length, `${table}.${column}`).toBeGreaterThan(0)
        expect(left, `${table}.${column}`).toEqual(ids.map(() => ({ org_id: ours.org, link: null })))
      }
    }
    await db.exec('rollback')
  })
})

describe('the keys 0056 leaves', () => {
  it('carry the organization between every two tables that have one, a table made later included', async () => {
    const db = await freshDatabase()
    const links = await linksOf(db)
    await db.close()
    expect(links.length).toBeGreaterThanOrEqual(LINKS.length)
    expect(links.filter(({ rule }) => !/^FOREIGN KEY \([^)]*\borg_id\b[^)]*\) REFERENCES \w+\([^)]*\borg_id\b[^)]*\)/.test(rule))).toEqual([])
  }, 60_000)

  it('do on a parent’s deletion what the keys before them did', async () => {
    const actions = async (through?: string): Promise<ReadonlyMap<string, string>> => {
      const db = await freshDatabase({ through })
      const links = await linksOf(db)
      await db.close()
      return new Map(links.map(({ table, rule }) => [`${table} ${/\((\w+)/.exec(rule)?.[1]}`, /ON DELETE (CASCADE|SET NULL|RESTRICT)/.exec(rule)?.[1] ?? 'nothing']))
    }
    const before = await actions(THE_ONE_BEFORE)
    expect([...LINKS].filter(({ table, column }) => !before.has(`${table} ${column}`))).toEqual([])
    expect(await actions()).toEqual(before)
  }, 60_000)

  it('are undone by the statements the header names, and may be made again', async () => {
    const before = await freshDatabase({ through: THE_ONE_BEFORE })
    const db = await freshDatabase()
    const made = await shapeOf(db)
    await db.exec(readMigration(MIGRATION))
    expect(await shapeOf(db)).toEqual(made)

    const undo = readMigration(MIGRATION).match(/^-- Undo:\n((?:--   .*\n)+)/m)?.[1]?.replace(/^--   /gm, '') ?? ''
    await db.exec(undo)
    expect(await shapeOf(db)).toEqual(await shapeOf(before))
    await db.exec(readMigration(MIGRATION))
    expect(await shapeOf(db)).toEqual(made)
    await Promise.all([before.close(), db.close()])
  }, 60_000)
})

const checkNamed = (name: string): string => readFileSync(fileURLToPath(new URL(`../../../../supabase/checks/${name}`, import.meta.url)), 'utf8')

describe('the check before 0056', () => {
  it('counts no row where each hangs from its own, and names the link of one that crosses, which stops the migration whole', async () => {
    const db = await freshDatabase({ through: THE_ONE_BEFORE })
    const ours = await organization(db, 'a')
    const theirs = await organization(db, 'b')
    const asked = async (): Promise<unknown> => (await db.query(checkNamed('before-0056.sql'))).rows[0]
    expect(await asked()).toEqual({ 'rows 0056 would refuse': 0, 'their links': null })

    const shape = await shapeOf(db)
    for (const link of LINKS) {
      await db.exec('begin')
      const crossed = await attempt(db, hang(link), [theirs[link.parent], ours.org])
      const rows = crossed.ok ? crossed.rows : 0
      expect(rows, `${link.table}.${link.column}`).toBeGreaterThan(0)
      expect(await asked()).toEqual({ 'rows 0056 would refuse': rows, 'their links': `${link.table}.${link.column} (${rows})` })
      await db.exec('rollback')
    }

    await db.query(hang(LINKS[0] as Link), [theirs.automation, ours.org])
    await expect(db.exec(readMigration(MIGRATION))).rejects.toThrow('automation_jobs_automation')
    await db.exec('rollback')
    expect(await shapeOf(db)).toEqual(shape)
    await db.close()
  }, 60_000)
})

describe('the check after 0056', () => {
  const TIED = '0056 every link between two rows carries their organization'
  const CHECKED = 'each was checked against every row'
  const STAYS = 'a row let go of keeps its organization'
  const FOUND = 'a parent that goes finds its rows by an index'
  const verdictOf = async (sql: string, through?: string): Promise<unknown> => {
    const db = await freshDatabase({ through })
    if (sql) await db.exec(sql)
    const { rows } = await db.query(checkNamed('after-0056.sql'))
    await db.close()
    return rows[0]
  }

  it('reads true in every column once it has run, and names what is missing before', async () => {
    expect(await verdictOf('')).toEqual({ [TIED]: true, [CHECKED]: true, [STAYS]: true, [FOUND]: true })
    expect(await verdictOf('', THE_ONE_BEFORE)).toEqual({ [TIED]: false, [CHECKED]: true, [STAYS]: false, [FOUND]: false })
  }, 60_000)

  const RUN = 'alter table public.channel_videos drop constraint channel_videos_run, add constraint channel_videos_run foreign key'
  it.each([
    [TIED, `alter table public.publications drop constraint publications_run, add constraint publications_run
              foreign key (run_id) references public.workflow_runs (id) on delete cascade`],
    [CHECKED, `${RUN} (run_id, org_id) references public.workflow_runs (id, org_id) on delete set null (run_id) not valid`],
    [STAYS, `${RUN} (run_id, org_id) references public.workflow_runs (id, org_id) on delete set null`],
    [FOUND, 'drop index public.idx_automation_jobs_run'],
  ])('“%s” is false once that is broken, and it alone', async (column, sql) => {
    expect(await verdictOf(sql)).toEqual({ [TIED]: true, [CHECKED]: true, [STAYS]: true, [FOUND]: true, [column]: false })
  }, 60_000)
})

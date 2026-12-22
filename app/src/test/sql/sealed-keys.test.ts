import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Migration 0046 (ADR-204, SEC-59): the table that keeps an engine's sealed key answers the server alone, as the
 * publishing accounts and the vault already do. Until it runs, any signed-in member of an organization, a viewer
 * included, reads the sealed key, the sealed webhook secret and the engine's address straight from PostgREST.
 */

type Db = Awaited<ReturnType<typeof freshDatabase>>

const PERMISSION_DENIED = '42501'
const SEALED = 'v2.k1.sealed-key'

async function organizationOf(db: Db, user: TestUser): Promise<string> {
  const { rows } = await db.query<{ org_id: string }>('select org_id from public.memberships where user_id = $1', [user.id])
  return rows[0]?.org_id ?? ''
}

/** An organization with an engine: its owner, and a viewer who joined it. */
async function shopWithAnEngine(db: Db): Promise<{ owner: TestUser; viewer: TestUser; orgId: string }> {
  const owner = await createUser(db, 'owner@shop.example.com', 'Owner')
  const viewer = await createUser(db, 'viewer@shop.example.com', 'Viewer')
  const orgId = await organizationOf(db, owner)
  await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'viewer')`, [orgId, viewer.id])
  await db.query(
    `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext, webhook_secret_ciphertext)
     values ($1, 'n8n', 'https://n8n.shop.example.com', $2, 'v2.k1.sealed-secret')`,
    [orgId, SEALED],
  )
  return { owner, viewer, orgId }
}

/** Every column the API's roles may read, as `table.column`, among those a condition on the name picks. */
async function readableByClients(db: Db, namedLike: string): Promise<{ found: string[]; readable: string[] }> {
  const { rows } = await db.query<{ name: string; readable: boolean }>(
    `select c.relname || '.' || a.attname as name,
            has_column_privilege('anon', c.oid, a.attnum, 'select') or has_column_privilege('authenticated', c.oid, a.attnum, 'select') as readable
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0 and not a.attisdropped and a.attname like $1
      order by 1`,
    [namedLike],
  )
  return { found: rows.map((row) => row.name), readable: rows.filter((row) => row.readable).map((row) => row.name) }
}

describe('before 0046', () => {
  let db: Db
  beforeAll(async () => {
    db = await freshDatabase({ through: '0045_ops_review.sql' })
  }, 60_000)
  afterAll(async () => db.close())

  it('handed an engine’s sealed key to any member who asked PostgREST for it', async () => {
    const { viewer, orgId } = await shopWithAnEngine(db)
    const { rows } = await asUser(db, viewer, () =>
      db.query<{ api_key_ciphertext: string }>('select api_key_ciphertext from public.engine_connections where org_id = $1', [orgId]),
    )
    expect(rows).toEqual([{ api_key_ciphertext: SEALED }])
  })
})

describe('after 0046', () => {
  let db: Db
  let shop: Awaited<ReturnType<typeof shopWithAnEngine>>
  beforeAll(async () => {
    db = await freshDatabase()
    shop = await shopWithAnEngine(db)
  }, 60_000)
  afterAll(async () => db.close())

  it('refuses every member, the owner included, and the anon key, each column of an engine’s connection', async () => {
    for (const column of ['api_key_ciphertext', 'webhook_secret_ciphertext', 'base_url', 'id', '*']) {
      const ask = `select ${column} from public.engine_connections`
      for (const person of [shop.owner, shop.viewer]) {
        expect(await asUser(db, person, () => attempt(db, ask)), ask).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
      expect(await asAnon(db, () => attempt(db, ask)), ask).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('leaves the server reading, adding, changing and removing it', async () => {
    await asServiceRole(db, async () => {
      expect(await attempt(db, 'select api_key_ciphertext from public.engine_connections where org_id = $1', [shop.orgId])).toEqual({ ok: true, rows: 1 })
      expect(
        await attempt(db, `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext) values ($1, 'make', 'https://eu1.make.com', 'v2.k1.x')`, [
          shop.orgId,
        ]),
      ).toEqual({ ok: true, rows: 1 })
      expect(await attempt(db, `update public.engine_connections set label = 'Shop' where org_id = $1`, [shop.orgId])).toEqual({ ok: true, rows: 2 })
      expect(await attempt(db, `delete from public.engine_connections where org_id = $1 and engine = 'make'`, [shop.orgId])).toEqual({ ok: true, rows: 1 })
    })
  })

  it('leaves its members reading the runs and the installs that name the connection', async () => {
    await db.query(
      `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status)
       select $1, id, 'run-1', 'wf-1', 'succeeded' from public.engine_connections where org_id = $1`,
      [shop.orgId],
    )
    expect(await asUser(db, shop.viewer, () => attempt(db, 'select * from public.workflow_runs'))).toEqual({ ok: true, rows: 1 })
    expect(await asUser(db, shop.viewer, () => attempt(db, 'select * from public.workflow_installs'))).toEqual({ ok: true, rows: 0 })
  })

  it('leaves no sealed column of any table to a client, whoever adds the next one', async () => {
    const { found, readable } = await readableByClients(db, '%\\_ciphertext')
    expect(found).toEqual(
      expect.arrayContaining([
        'engine_connections.api_key_ciphertext',
        'engine_connections.webhook_secret_ciphertext',
        'org_secrets.value_ciphertext',
        'publishing_accounts.refresh_ciphertext',
      ]),
    )
    expect(readable).toEqual([])
  })
})

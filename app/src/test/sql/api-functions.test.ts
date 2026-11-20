import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Migration 0026 (ISSUES W-123): the helpers row-level security calls answer only signed-in people and the
 * server, the trigger functions answer nobody through the API, and the anon key reads none of the tables it
 * still held. What it must not break: a signed-in person's own reads, the policies, and every trigger, which
 * Postgres runs for whoever writes the row, whether or not that role may EXECUTE the trigger's function.
 */

type Db = Awaited<ReturnType<typeof freshDatabase>>

const PERMISSION_DENIED = '42501'
const HELPERS = [
  'select public.auth_org_id()',
  'select * from public.auth_org_ids()',
  'select public.is_org_member(gen_random_uuid())',
  'select public.org_role(gen_random_uuid())',
  'select public.can_write_org(gen_random_uuid())',
  'select public.can_administer_org(gen_random_uuid())',
] as const
const TRIGGER_FUNCTIONS = ['select public.guard_last_owner()', 'select public.handle_new_user()', 'select public.set_updated_at()'] as const
const ANON_TABLES = ['organizations', 'memberships', 'profiles', 'engine_connections', 'workflow_installs', 'workflow_runs', 'managed_servers'] as const

describe('before 0026, the doors the linter named were open', () => {
  let db: Db
  beforeAll(async () => {
    db = await freshDatabase({ through: '0025_publishing_snapchat_x_pinterest.sql' })
  }, 60_000)
  afterAll(async () => db.close())

  it('let the anon key call the helpers and read the tables, finding nothing', async () => {
    await asAnon(db, async () => {
      expect(await attempt(db, 'select public.is_org_member(gen_random_uuid())')).toMatchObject({ ok: true })
      expect(await attempt(db, 'select * from public.organizations')).toEqual({ ok: true, rows: 0 })
    })
  })
})

describe('after 0026', () => {
  let db: Db
  let owner: TestUser
  let orgId: string

  beforeAll(async () => {
    db = await freshDatabase()
    owner = await createUser(db, 'owner@shop.example.com', 'Owner')
    const { rows } = await db.query<{ org_id: string }>('select org_id from public.memberships where user_id = $1', [owner.id])
    orgId = rows[0]?.org_id ?? ''
  }, 60_000)
  afterAll(async () => db.close())

  it('refuses the anon key every helper and every trigger function', async () => {
    await asAnon(db, async () => {
      for (const sql of [...HELPERS, ...TRIGGER_FUNCTIONS]) {
        expect(await attempt(db, sql), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    })
  })

  it('refuses the anon key the seven tables outright, instead of an empty answer', async () => {
    await asAnon(db, async () => {
      for (const table of ANON_TABLES) {
        expect(await attempt(db, `select * from public.${table}`), table).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    })
  })

  it('refuses a signed-in person the trigger functions', async () => {
    await asUser(db, owner, async () => {
      for (const sql of TRIGGER_FUNCTIONS) {
        expect(await attempt(db, sql), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    })
  })

  it('still answers a signed-in person about their own organization, and the policies still let them read it', async () => {
    await asUser(db, owner, async () => {
      const role = await db.query<{ role: string }>('select public.org_role($1) as role', [orgId])
      expect(role.rows[0]?.role).toBe('owner')
      // rows read, not `attempt`'s count: Postgres reports no affected rows for a SELECT
      expect((await db.query('select * from public.organizations where id = $1', [orgId])).rows).toHaveLength(1)
      expect((await db.query('select * from public.memberships where org_id = $1', [orgId])).rows).toHaveLength(1)
    })
  })

  it('leaves the server every helper', async () => {
    await asServiceRole(db, async () => {
      expect(await attempt(db, 'select public.is_org_member(gen_random_uuid())')).toMatchObject({ ok: true })
    })
  })

  it('keeps every trigger firing for a role that holds no EXECUTE on its function', async () => {
    // bypassrls: the question is the trigger's function alone, as for the server's role on production; a role
    // under row-level security would also need the policies' helpers, which only the API's roles hold now
    await db.exec(`
      create role row_writer nologin bypassrls;
      grant usage on schema auth to row_writer;
      grant insert on auth.users to row_writer;
      grant select, update on public.engine_connections to row_writer;
      grant select, update, delete on public.memberships to row_writer;
    `)
    const executable = await db.query<{ name: string; may: boolean }>(
      `select name, has_function_privilege('row_writer', 'public.' || name || '()', 'execute') as may
         from unnest(array['handle_new_user', 'set_updated_at', 'guard_last_owner']) as name`,
    )
    expect(executable.rows.every((row) => !row.may)).toBe(true)

    // handle_new_user: a new sign-up still gets its profile and first organization
    await db.exec('set role row_writer')
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'new@shop.example.com', '{}')`)
    await db.exec('reset role')
    const provisioned = await db.query("select 1 from public.profiles p join auth.users u on u.id = p.user_id where u.email = 'new@shop.example.com'")
    expect(provisioned.rows).toHaveLength(1)

    // set_updated_at: an update still moves updated_at
    await db.query(
      `insert into public.engine_connections (org_id, engine, label, base_url, api_key_ciphertext, status, updated_at)
       values ($1, 'n8n', 'Engine', 'https://engine.example.com', 'v2.x', 'connected', now() - interval '1 day')`,
      [orgId],
    )
    await db.exec('set role row_writer')
    await db.query(`update public.engine_connections set label = 'Engine 2' where org_id = $1`, [orgId])
    await db.exec('reset role')
    const moved = await db.query<{ fresh: boolean }>(`select updated_at > now() - interval '1 minute' as fresh from public.engine_connections where org_id = $1`, [orgId])
    expect(moved.rows[0]?.fresh).toBe(true)

    // guard_last_owner: the last owner still cannot be removed
    await db.exec('set role row_writer')
    const removed = await attempt(db, 'delete from public.memberships where org_id = $1', [orgId])
    await db.exec('reset role')
    expect(removed.ok).toBe(false)
  })

  it('runs set_updated_at on an empty search path', async () => {
    const { rows } = await db.query<{ config: string[] | null }>(
      `select proconfig as config from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'set_updated_at'`,
    )
    expect(rows[0]?.config).toEqual(['search_path=""'])
  })
})

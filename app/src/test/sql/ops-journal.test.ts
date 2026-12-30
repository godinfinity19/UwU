import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { settleAs, type Outcome } from './ops-orders'
import { retire } from './ops-retire'

/**
 * The journal Rust Ops reserves a provider command in before it sends it (migration 0033, ADR-180), as Postgres
 * decides it. The database is the last guard against a second order: whatever the planner gets wrong, one intent is
 * reserved once, a stale generation reserves nothing, a server has one command in flight, and an outcome is written
 * by the holder of the current claim, before its lease runs out by the database's clock.
 *
 * PGlite has one session, so two transactions cannot interleave here; the race itself was run on Postgres 16 with
 * two sessions (W-218).
 */

type Verdict = { verdict: string; intent_id: number | null; claim_version: number | null }

let db: PGlite
let user: TestUser
let orgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

/** Run `fn` as Rust Ops' own role, the one that writes the journal, and only through its doors (W-223). */
async function asOps<T>(on: PGlite, fn: () => Promise<T>): Promise<T> {
  await on.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await on.exec('reset role')
  }
}

const ops = <T>(fn: () => Promise<T>): Promise<T> => asOps(db, fn)

async function newServer(): Promise<string> {
  const res = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'ovh') returning id`, [orgId]),
  )
  const id = res.rows[0]?.id
  if (!id) throw new Error('managed_servers insert returned no id')
  return id
}

async function adopt(server: string): Promise<number | null> {
  const res = await ops(() => db.query<{ g: number | null }>(`select public.ops_adopt($1) as g`, [server]))
  return res.rows[0]?.g ?? null
}

async function reserve(server: string, generation: number, kind: string, attemptNo = 1, holder = 'ops-a', leaseSeconds = 120): Promise<Verdict> {
  const res = await ops(() =>
    db.query<Verdict>(`select * from public.ops_reserve($1, $2, $3, $4, $5, $6)`, [server, generation, kind, attemptNo, holder, leaseSeconds]),
  )
  const row = res.rows[0]
  if (!row) throw new Error('ops_reserve returned no row')
  return row
}

/** The reserved intent's id; a test that expected a reservation fails here when there was none. */
function idOf(v: Verdict): number {
  if (v.intent_id === null) throw new Error(`expected a reservation, got ${v.verdict}`)
  return v.intent_id
}

const settle = (intent: number, claim: number, outcome: Outcome, ref?: string): Promise<boolean> =>
  settleAs(db, { intent_id: intent, claim_version: claim }, outcome, ref)

async function reclaim(intent: number, holder: string): Promise<number | null> {
  const res = await ops(() => db.query<{ v: number | null }>(`select public.ops_reclaim($1, $2, 120) as v`, [intent, holder]))
  return res.rows[0]?.v ?? null
}

/** The test moves time by hand, as the table's owner: the server itself may not write the journal (W-223). */
const expireLease = (intent: number) => db.query(`update public.ops_intents set leased_until = now() - interval '1 second' where id = $1`, [intent])

const intentsOf = async (server: string) =>
  (await serve(() => db.query(`select kind, attempt, outcome from public.ops_intents where server_id = $1 order by id`, [server]))).rows

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'ops@example.com')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
  // a second organization, so a write that takes the wrong one shows
  await createUser(db, 'other@example.com')
})

afterAll(async () => {
  await db.close()
})

describe('an allocation and its generation', () => {
  it('is adopted once, at generation 1, under the server’s own organization', async () => {
    const server = await newServer()
    expect(await adopt(server)).toBe(1)
    expect(await adopt(server)).toBe(1)
    const row = await serve(() => db.query<{ org_id: string }>(`select org_id from public.ops_allocations where server_id = $1`, [server]))
    expect(row.rows).toEqual([{ org_id: orgId }])
  })

  it('adopts nothing for a server that does not exist', async () => {
    expect(await adopt('00000000-0000-4000-8000-0000000000ff')).toBeNull()
  })

  it('never goes back, even by its owner’s direct write', async () => {
    const server = await newServer()
    await adopt(server)
    await retire(db, server)
    const back = await attempt(db, `update public.ops_allocations set generation = 1 where server_id = $1`, [server])
    expect(back).toMatchObject({ ok: false, code: '23514' })
  })
})

describe('reserving an intent', () => {
  it('reserves an intent once: the second controller is told it is taken', async () => {
    const server = await newServer()
    await adopt(server)
    const first = await reserve(server, 1, 'create')
    expect(first).toMatchObject({ verdict: 'reserved', claim_version: 1 })
    expect(await reserve(server, 1, 'create', 1, 'ops-b')).toMatchObject({ verdict: 'taken', intent_id: null })
    expect(await intentsOf(server)).toEqual([{ kind: 'create', attempt: 1, outcome: 'reserved' }])
  })

  it('writes the allocation’s organization, not one the caller names', async () => {
    const server = await newServer()
    await adopt(server)
    const { intent_id } = await reserve(server, 1, 'create')
    const row = await serve(() => db.query(`select org_id from public.ops_intents where id = $1`, [intent_id]))
    expect(row.rows).toEqual([{ org_id: orgId }])
  })

  it('reserves nothing under a stale generation, or for a server never adopted', async () => {
    const server = await newServer()
    await adopt(server)
    await retire(db, server)
    expect(await reserve(server, 1, 'create')).toMatchObject({ verdict: 'stale', intent_id: null })
    expect(await reserve(await newServer(), 1, 'create')).toMatchObject({ verdict: 'unadopted', intent_id: null })
    expect(await intentsOf(server)).toEqual([])
  })

  it('holds one command in flight per server: another kind or the next attempt waits', async () => {
    const server = await newServer()
    await adopt(server)
    await reserve(server, 1, 'create')
    expect(await reserve(server, 1, 'cancel')).toMatchObject({ verdict: 'busy' })
    expect(await reserve(server, 1, 'create', 2)).toMatchObject({ verdict: 'busy' })
  })

  it('tries again after a refusal, and never after an accepted order', async () => {
    const server = await newServer()
    await adopt(server)
    const first = await reserve(server, 1, 'create')
    expect(await settle(idOf(first), 1, 'refused')).toBe(true)
    const second = await reserve(server, 1, 'create', 2)
    expect(second).toMatchObject({ verdict: 'reserved' })
    expect(await settle(idOf(second), 1, 'accepted', 'ovh-order-123')).toBe(true)
    expect(await reserve(server, 1, 'create', 3)).toMatchObject({ verdict: 'done' })
  })

  it('orders a server once and ends it once, whatever generation asks again', async () => {
    const server = await newServer()
    await adopt(server)
    const order = await reserve(server, 1, 'create')
    expect(await settle(idOf(order), 1, 'accepted', 'ovh-order-124')).toBe(true)
    await retire(db, server)
    expect(await reserve(server, 2, 'create')).toMatchObject({ verdict: 'done' })
    const end = await reserve(server, 2, 'cancel')
    expect(await settle(idOf(end), 1, 'accepted')).toBe(true)
    await retire(db, server)
    expect(await reserve(server, 3, 'cancel')).toMatchObject({ verdict: 'done' })
    // the index holds even against the table's owner, who is the only one who may write a row by hand
    const forced = await attempt(
      db,
      `insert into public.ops_intents
         (org_id, server_id, generation, kind, attempt, outcome, provider_ref, holder, leased_until, settled_at)
       values ($1, $2, 3, 'create', 1, 'accepted', 'ovh-order-125', 'ops-a', now(), now())`,
      [orgId, server],
    )
    expect(forced).toMatchObject({ ok: false, code: '23505' })
  })

  it('refuses a lease outside one second to fifteen minutes, and an attempt past the ceiling', async () => {
    const server = await newServer()
    await adopt(server)
    const call = (attemptNo: number, lease: number) =>
      ops(() => attempt(db, `select * from public.ops_reserve($1, 1, 'create', $2, 'ops-a', $3)`, [server, attemptNo, lease]))
    expect(await call(1, 0)).toMatchObject({ ok: false, code: '22023' })
    expect(await call(1, 901)).toMatchObject({ ok: false, code: '22023' })
    expect(await call(21, 120)).toMatchObject({ ok: false, code: '23514' })
  })
})

describe('settling an outcome', () => {
  it('is written by the claim’s holder, once', async () => {
    const server = await newServer()
    await adopt(server)
    const id = idOf(await reserve(server, 1, 'cancel'))
    expect(await settle(id, 2, 'accepted')).toBe(false)
    expect(await settle(id, 1, 'accepted')).toBe(true)
    expect(await settle(id, 1, 'refused')).toBe(false)
  })

  it('refuses an accepted order without the provider’s id, so a lost server can be found again', async () => {
    const server = await newServer()
    await adopt(server)
    const { intent_id } = await reserve(server, 1, 'create')
    const res = await ops(() => attempt(db, `select public.ops_settle($1, 1, 'accepted', null)`, [intent_id]))
    expect(res).toMatchObject({ ok: false, code: '23514' })
  })

  it('fences a holder whose lease ran out: the next holder reclaims and settles, the old one cannot', async () => {
    const server = await newServer()
    await adopt(server)
    const id = idOf(await reserve(server, 1, 'create'))
    expect(await reclaim(id, 'ops-b')).toBeNull()
    await expireLease(id)
    expect(await settle(id, 1, 'accepted', 'ovh-order-1')).toBe(false)
    expect(await reclaim(id, 'ops-b')).toBe(2)
    expect(await settle(id, 1, 'accepted', 'ovh-order-1')).toBe(false)
    expect(await settle(id, 2, 'accepted', 'ovh-order-1')).toBe(true)
  })

  it('keeps an unknown answer open until a lookup settles it', async () => {
    const server = await newServer()
    await adopt(server)
    const id = idOf(await reserve(server, 1, 'create'))
    expect(await settle(id, 1, 'unknown')).toBe(true)
    expect(await reserve(server, 1, 'create', 2)).toMatchObject({ verdict: 'busy' })
    expect(await settle(id, 1, 'unknown')).toBe(false)
    expect(await settle(id, 1, 'accepted', 'ovh-order-9')).toBe(true)
  })
})

describe('who holds the journal', () => {
  it('is ours alone: a person and the anonymous key read nothing and call nothing', async () => {
    for (const run of [<T>(fn: () => Promise<T>) => asUser(db, user, fn), <T>(fn: () => Promise<T>) => asAnon(db, fn)]) {
      expect(await run(() => attempt(db, `select * from public.ops_intents`))).toMatchObject({ ok: false, code: '42501' })
      expect(await run(() => attempt(db, `select * from public.ops_allocations`))).toMatchObject({ ok: false, code: '42501' })
    }
    // a refusal inside the function would hide an open door, so the grant itself is read
    const doors = await db.query<{ name: string; anon: boolean; signed_in: boolean }>(
      `select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as signed_in
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'ops\\_%' order by 1`,
    )
    expect(doors.rows.map((d) => d.name)).toEqual([
      'ops_adopt',
      'ops_agent_asked',
      'ops_agent_end',
      'ops_agent_enroll',
      'ops_agent_open',
      'ops_agent_standing',
      'ops_agents_end_with_authority',
      'ops_agents_silent',
      'ops_agents_unclaimed',
      'ops_ask',
      'ops_authority_edges',
      'ops_authority_held',
      'ops_authority_moves_forward',
      'ops_authority_unreported',
      'ops_desire',
      'ops_desire_waits',
      'ops_desires_end_follows',
      'ops_desires_undone',
      'ops_dispatch_answer',
      'ops_dispatch_back',
      'ops_dispatch_found',
      'ops_dispatch_once',
      'ops_dispatches_of',
      'ops_generation_only_grows',
      'ops_host_seen',
      'ops_is_a_persons',
      'ops_leads_to',
      'ops_move',
      'ops_move_by',
      'ops_reclaim',
      'ops_reinstall_found',
      'ops_release_keep',
      'ops_release_keep_over_work',
      'ops_release_newest',
      'ops_release_put_off',
      'ops_release_refuse',
      'ops_release_report',
      'ops_release_reserve',
      'ops_release_unheard',
      'ops_releases_unended',
      'ops_report',
      'ops_reserve',
      'ops_resume',
      'ops_review',
      'ops_server_address',
      'ops_server_draw',
      'ops_server_drawn',
      'ops_server_picture',
      'ops_settle',
      'ops_signed_in_lately',
      'ops_start_close',
      'ops_start_open',
      'ops_takes_releases',
      'ops_within_limits',
    ])
    expect(doors.rows.filter((d) => d.anon || d.signed_in)).toEqual([])
  })

  it('lets the server read the journal and nothing more: no direct write, and no door either (W-223)', async () => {
    const server = await newServer()
    await adopt(server)
    const id = idOf(await reserve(server, 1, 'create'))
    const asServer = (sql: string, params: unknown[] = []) => serve(() => attempt(db, sql, params))
    expect(await asServer(`select count(*) from public.ops_intents where server_id = $1`, [server])).toMatchObject({ ok: true })
    // the claim version is readable, so a door the server's key could call would let it settle what it did not send
    expect(await asServer(`select public.ops_settle($1, 1, 'refused', null)`, [id])).toMatchObject({ ok: false, code: '42501' })
    expect(await asServer(`select public.ops_adopt($1)`, [await newServer()])).toMatchObject({ ok: false, code: '42501' })
    expect(await asServer(`update public.ops_intents set outcome = 'accepted', provider_ref = 'forged' where id = $1`, [id])).toMatchObject({
      ok: false,
      code: '42501',
    })
    expect(await asServer(`update public.ops_allocations set generation = generation + 1 where server_id = $1`, [server])).toMatchObject({
      ok: false,
      code: '42501',
    })
    expect(
      await asServer(
        `insert into public.ops_intents (org_id, server_id, generation, kind, attempt, holder, leased_until)
         values ($1, $2, 1, 'create', 2, 'forger', now() + interval '1 minute')`,
        [orgId, server],
      ),
    ).toMatchObject({ ok: false, code: '42501' })
    expect(await asServer(`insert into public.ops_allocations (server_id, org_id) values ($1, $2)`, [server, orgId])).toMatchObject({
      ok: false,
      code: '42501',
    })
    expect(await intentsOf(server)).toEqual([{ kind: 'create', attempt: 1, outcome: 'reserved' }])
  })

  it('gives Rust Ops’ own role the doors and the reading, and nothing else, with no sign-in until the owner sets one', async () => {
    const role = await db.query<{ can_login: boolean; bypasses: boolean }>(
      `select rolcanlogin as can_login, rolbypassrls as bypasses from pg_roles where rolname = 'uwu_ops'`,
    )
    expect(role.rows).toEqual([{ can_login: false, bypasses: false }])
    // a grant row-level security then hides every row of would read as an empty journal: nothing in flight
    const server = await newServer()
    await adopt(server)
    await reserve(server, 1, 'create')
    const seen = await ops(() =>
      db.query<{ intents: number; allocations: number }>(
        `select (select count(*)::int from public.ops_intents where server_id = $1) as intents,
                (select count(*)::int from public.ops_allocations where server_id = $1) as allocations`,
        [server],
      ),
    )
    expect(seen.rows).toEqual([{ intents: 1, allocations: 1 }])
    const tables = await db.query<{ name: string; reads: boolean; writes: boolean }>(
      `select c.relname as name, has_table_privilege('uwu_ops', c.oid, 'SELECT') as reads,
              has_table_privilege('uwu_ops', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE') as writes
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and (has_table_privilege('uwu_ops', c.oid, 'SELECT') or has_table_privilege('uwu_ops', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE'))
        order by 1`,
    )
    expect(tables.rows).toEqual([
      { name: 'ops_allocations', reads: true, writes: false },
      { name: 'ops_authority_moves', reads: true, writes: false },
      { name: 'ops_desires', reads: true, writes: false },
      { name: 'ops_intents', reads: true, writes: false },
      { name: 'ops_reports', reads: true, writes: false },
    ])
    const doors = await db.query<{ name: string }>(
      `select p.proname as name from pg_proc p
        where p.pronamespace = 'public'::regnamespace and has_function_privilege('uwu_ops', p.oid, 'execute')
          and p.proname like 'ops\\_%' order by 1`,
    )
    expect(doors.rows.map((d) => d.name)).toEqual([
      'ops_adopt',
      'ops_agent_end',
      'ops_desire_waits',
      'ops_host_seen',
      'ops_move',
      'ops_reclaim',
      'ops_release_keep',
      'ops_release_keep_over_work',
      'ops_release_reserve',
      'ops_reserve',
      'ops_settle',
    ])
  })

  it('gives the product’s server its own doors, and none that orders or takes over, or moves a server in nobody’s name', async () => {
    const doors = await db.query<{ name: string }>(
      `select p.proname as name from pg_proc p
        where p.pronamespace = 'public'::regnamespace and has_function_privilege('service_role', p.oid, 'execute')
          and p.proname like 'ops\\_%' order by 1`,
    )
    expect(doors.rows.map((d) => d.name)).toEqual([
      'ops_agent_enroll',
      'ops_agent_standing',
      'ops_agents_silent',
      'ops_agents_unclaimed',
      'ops_desires_undone',
      'ops_reinstall_found',
      'ops_release_newest',
      'ops_release_put_off',
      'ops_release_refuse',
      'ops_release_report',
      'ops_release_unheard',
      'ops_releases_unended',
      'ops_report',
      'ops_resume',
      'ops_review',
      'ops_start_close',
      'ops_start_open',
    ])
  })

  it('keeps a server with a journal from being deleted, so an order cannot drop out of the books', async () => {
    const server = await newServer()
    await adopt(server)
    await reserve(server, 1, 'create')
    const gone = await serve(() => attempt(db, `delete from public.managed_servers where id = $1`, [server]))
    expect(gone).toMatchObject({ ok: false, code: '23001' })
    const erased = await serve(() => attempt(db, `delete from public.ops_intents where server_id = $1`, [server]))
    expect(erased).toMatchObject({ ok: false, code: '42501' })
  })

  it('works for Rust Ops’ role, and reads for the server, under the default Supabase announced for new tables', async () => {
    const announced = await freshDatabase({ defaults: 'announced' })
    const owner = await createUser(announced, 'ops2@example.com')
    const org = await announced.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
    const made = await asServiceRole(announced, () =>
      announced.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'ovh') returning id`, [org.rows[0]?.org_id]),
    )
    const server = made.rows[0]?.id
    const verdict = await asOps(announced, async () => {
      await announced.query(`select public.ops_adopt($1)`, [server])
      return announced.query<Verdict>(`select * from public.ops_reserve($1, 1, 'create', 1, 'ops-a', 60)`, [server])
    })
    expect(verdict.rows[0]?.verdict).toBe('reserved')
    const read = await asServiceRole(announced, () =>
      announced.query<{ n: number }>(`select count(*)::int as n from public.ops_intents where server_id = $1`, [server]),
    )
    expect(read.rows).toEqual([{ n: 1 }])
    await announced.close()
  }, 60_000)

  it('is created once: the migration run again keeps every row', async () => {
    const before = await serve(() => db.query<{ n: number }>(`select count(*)::int as n from public.ops_intents`))
    await db.exec(readMigration('0033_ops_journal.sql'))
    const after = await serve(() => db.query<{ n: number }>(`select count(*)::int as n from public.ops_intents`))
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n)
  })
})

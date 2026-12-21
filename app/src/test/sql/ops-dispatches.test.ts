import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * The receipt the product's hosting door adds before it calls the provider for Rust Ops (migration 0035, ADR-190).
 * One statement, in the database's clock, finds the intent reserved, its lease running and its generation current,
 * and adds the receipt; a second command for the same intent is a repeat and reaches no provider.
 */

type Dispatch = { verdict: string; intent_id: number | null; org_id: string | null }

let db: PGlite
let user: TestUser
let orgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

/** Rust Ops' own role, through the journal's doors (0033). */
async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** A server adopted at generation 1, with a `create` reserved for attempt 1. */
async function reservedServer(): Promise<{ server: string; intent: number; claim: number }> {
  const made = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = made.rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  const reserved = await ops(() =>
    db.query<{ intent_id: number; claim_version: number }>(`select * from public.ops_reserve($1, 1, 'create', 1, 'ops-a', 120)`, [server]),
  )
  const row = reserved.rows[0]
  if (!row?.intent_id) throw new Error('expected a reservation')
  return { server, intent: row.intent_id, claim: row.claim_version }
}

async function dispatch(server: string, generation = 1, kind = 'create', attemptNo = 1): Promise<Dispatch> {
  const res = await serve(() =>
    db.query<Dispatch>(`select * from public.ops_dispatch_once($1, $2, $3, $4)`, [server, generation, kind, attemptNo]),
  )
  const row = res.rows[0]
  if (!row) throw new Error('ops_dispatch_once returned no row')
  return row
}

const receiptsOf = async (intent: number) =>
  (await serve(() => db.query(`select intent_id, org_id from public.ops_dispatches where intent_id = $1`, [intent]))).rows

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'dispatch@example.com')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
  // a second organization, so a receipt filed under the wrong one shows
  await createUser(db, 'other@example.com')
})

afterAll(async () => {
  await db.close()
})

describe('a command for a reserved intent', () => {
  it('is dispatched once, under the intent’s own organization: the second is a repeat', async () => {
    const { server, intent } = await reservedServer()
    expect(await dispatch(server)).toEqual({ verdict: 'dispatch', intent_id: intent, org_id: orgId })
    expect(await dispatch(server)).toEqual({ verdict: 'repeat', intent_id: intent, org_id: orgId })
    expect(await receiptsOf(intent)).toEqual([{ intent_id: intent, org_id: orgId }])
  })

  it('is still a repeat once the intent was settled', async () => {
    const { server, intent, claim } = await reservedServer()
    await dispatch(server)
    await ops(() => db.query(`select public.ops_settle($1, $2, 'accepted', '9001')`, [intent, claim]))
    expect((await dispatch(server)).verdict).toBe('repeat')
  })
})

describe('a command the journal does not hold', () => {
  it('finds no intent nobody reserved', async () => {
    const { server } = await reservedServer()
    expect(await dispatch(server, 1, 'cancel')).toEqual({ verdict: 'unreserved', intent_id: null, org_id: null })
    expect(await dispatch(server, 1, 'create', 2)).toEqual({ verdict: 'unreserved', intent_id: null, org_id: null })
  })

  it('is stale under a generation that moved', async () => {
    const { server, intent } = await reservedServer()
    await ops(() => db.query(`select public.ops_advance($1, 1)`, [server]))
    expect((await dispatch(server)).verdict).toBe('stale')
    expect(await receiptsOf(intent)).toEqual([])
  })

  it('is unreserved once its lease ended, by the database’s clock', async () => {
    const { server, intent } = await reservedServer()
    await db.query(`update public.ops_intents set leased_until = now() - interval '1 second' where id = $1`, [intent])
    expect((await dispatch(server)).verdict).toBe('unreserved')
    expect(await receiptsOf(intent)).toEqual([])
  })

  it('is unreserved once it was settled without a receipt', async () => {
    const { server, intent, claim } = await reservedServer()
    await ops(() => db.query(`select public.ops_settle($1, $2, 'unknown', null)`, [intent, claim]))
    expect((await dispatch(server)).verdict).toBe('unreserved')
  })

  it('refuses a command it does not know', async () => {
    const { server } = await reservedServer()
    const sent = await serve(() => attempt(db, `select * from public.ops_dispatch_once($1, 1, 'delete', 1)`, [server]))
    expect(sent).toMatchObject({ ok: false, code: '22023' })
  })
})

describe('who reaches the receipts', () => {
  it('lets the server read them and add one only through its door', async () => {
    const { server, intent } = await reservedServer()
    await dispatch(server)
    const direct = await serve(() => attempt(db, `insert into public.ops_dispatches (intent_id, org_id) values ($1, $2)`, [intent, orgId]))
    expect(direct).toMatchObject({ ok: false, code: '42501' })
    expect(await serve(() => attempt(db, `update public.ops_dispatches set org_id = org_id`))).toMatchObject({ ok: false, code: '42501' })
    expect(await serve(() => attempt(db, `delete from public.ops_dispatches`))).toMatchObject({ ok: false, code: '42501' })
  })

  it('lets no page or visitor call the door or read a receipt', async () => {
    const { server } = await reservedServer()
    for (const as of [<T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      expect(await as(() => attempt(db, `select * from public.ops_dispatch_once($1, 1, 'create', 1)`, [server]))).toMatchObject({ ok: false, code: '42501' })
      expect(await as(() => attempt(db, `select * from public.ops_dispatches`))).toMatchObject({ ok: false, code: '42501' })
    }
    expect(await ops(() => attempt(db, `select * from public.ops_dispatch_once($1, 1, 'create', 1)`, [server]))).toMatchObject({ ok: false, code: '42501' })
  })
})

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { asServiceRole, attempt, createUser, freshDatabase, type TestUser } from './harness'
import { setLimits, settleAs, wantEnd, wantServer, type Outcome } from './ops-orders'
import { retire } from './ops-retire'

/**
 * What a person is needed for (migration 0061, ADR-249): Rust Ops writes on a wish what it waits for one with, and
 * the product's minute hears of each such wish, and of each the hours have passed over, once. A server that is paid
 * for and wanted by nobody, or paid for by a customer and never ordered, is found by its age and not by a complaint.
 */

type Undone = { server_id: string; org_id: string; desired: string; waits_for: string | null; since: Date }

const INVALID_PARAMETER_VALUE = '22023'
const CHECK_VIOLATION = '23514'
const HOURS = 1

let db: PGlite
let user: TestUser
let orgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

/** Rust Ops' own role (0033). */
async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** A server in the journal, at generation 1. */
async function adopted(): Promise<string> {
  const { rows } = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  return server
}

/** What Rust Ops waits for a person with, or null once it waits no more. */
async function waits(server: string, word: string | null, seen = 1): Promise<boolean | undefined> {
  const { rows } = await ops(() => db.query<{ written: boolean }>(`select public.ops_desire_waits($1, $2, $3) as written`, [server, seen, word]))
  return rows[0]?.written
}

/** Puts the wish's writing `hours` back. */
const age = (server: string, hours: number) =>
  db.query(`update public.ops_desires set written_at = now() - make_interval(hours => $2) where server_id = $1`, [server, hours])

const undone = async (hours: number | null = HOURS): Promise<Undone[]> =>
  (await serve(() => db.query<Undone>(`select * from public.ops_desires_undone($1)`, [hours]))).rows

/** The provider's answer to the first `kind` for the server, from the reservation on. */
async function answered(server: string, kind: 'create' | 'cancel', outcome: Outcome): Promise<void> {
  const { rows } = await ops(() =>
    db.query<{ intent_id: number; claim_version: number }>(`select * from public.ops_reserve($1, 1, $2, 1, 'ops-a', 120)`, [server, kind]),
  )
  const reserved = rows[0]
  if (!reserved) throw new Error(`the ${kind} was not reserved`)
  expect(await settleAs(db, reserved, outcome)).toBe(true)
}

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'wishes@example.com')
  await setLimits(db)
  const { rows } = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = rows[0]?.org_id ?? ''
}, 60_000)

beforeEach(async () => {
  await db.query(`delete from public.ops_desires`)
})

afterAll(async () => {
  await db.close()
})

describe('what Rust Ops waits for a person with', () => {
  it('is told at once and once, with its word and since when', async () => {
    const server = await adopted()
    await wantServer(db, server)
    expect(await undone()).toEqual([])
    expect(await waits(server, 'orders_spent')).toBe(true)
    expect(await undone()).toEqual([
      { server_id: server, org_id: orgId, desired: 'running', waits_for: 'orders_spent', since: expect.any(Date) as Date },
    ])
    expect(await undone()).toEqual([])
  })

  it('is written only when it changes, so a word said at every look is told once', async () => {
    const server = await adopted()
    await wantServer(db, server)
    await waits(server, 'orders_spent')
    await undone()
    expect(await waits(server, 'orders_spent')).toBe(false)
    expect(await undone()).toEqual([])
    expect(await waits(server, 'end_not_seen')).toBe(true)
    expect((await undone()).map((wish) => wish.waits_for)).toEqual(['end_not_seen'])
  })

  it('is let go once Rust Ops waits no more, and by a new wish', async () => {
    const server = await adopted()
    await wantServer(db, server)
    expect(await waits(server, null)).toBe(false)
    await waits(server, 'orders_spent')
    expect(await waits(server, null)).toBe(true)
    expect(await undone()).toEqual([])
    await waits(server, 'orders_spent')
    await wantServer(db, server)
    expect(await undone()).toEqual([])
    const { rows } = await db.query(`select waits_for, waits_since, told_at from public.ops_desires where server_id = $1`, [server])
    expect(rows).toEqual([{ waits_for: null, waits_since: null, told_at: null }])
  })

  it('is written on the wish it read alone, never on a later one or on none', async () => {
    const server = await adopted()
    expect(await waits(server, 'orders_spent')).toBe(false)
    await wantServer(db, server)
    expect(await waits(server, 'orders_spent', 2)).toBe(false)
    expect(await undone()).toEqual([])
  })

  it.each(['', 'Orders spent', 'a'.repeat(41)])('is one plain word, never %j', async (word) => {
    const server = await adopted()
    await wantServer(db, server)
    const said = await ops(() => attempt(db, `select public.ops_desire_waits($1, 1, $2)`, [server, word]))
    expect(said).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })
})

describe('a wish the hours have passed over', () => {
  it('is told once: a server wanted and not ordered', async () => {
    const [young, late] = [await adopted(), await adopted()]
    for (const server of [young, late]) await wantServer(db, server)
    await age(late, 2)
    expect((await undone()).map((wish) => [wish.server_id, wish.desired, wish.waits_for])).toEqual([[late, 'running', null]])
    expect(await undone()).toEqual([])
  })

  it('is told of a server whose order the provider turned away, and not of one it took', async () => {
    const [refused, taken] = [await adopted(), await adopted()]
    for (const server of [refused, taken]) await wantServer(db, server)
    await answered(refused, 'create', 'refused')
    await answered(taken, 'create', 'accepted')
    for (const server of [refused, taken]) await age(server, 2)
    expect((await undone()).map((wish) => wish.server_id)).toEqual([refused])
  })

  it('is told of a contract still standing after its end was wanted, and not of one that ended or never began', async () => {
    const [standing, unsure, ended, never] = [await adopted(), await adopted(), await adopted(), await adopted()]
    for (const server of [standing, unsure, ended]) await wantServer(db, server)
    await answered(standing, 'create', 'accepted')
    await answered(unsure, 'create', 'unknown')
    await answered(ended, 'create', 'accepted')
    for (const server of [standing, unsure, ended, never]) await wantEnd(db, server)
    await answered(ended, 'cancel', 'accepted')
    for (const [at, server] of [standing, unsure, ended, never].entries()) await age(server, 9 - at)
    expect((await undone()).map((wish) => [wish.server_id, wish.desired])).toEqual([
      [standing, 'ended'],
      [unsure, 'ended'],
    ])
  })

  it('does not ring for a server that was ordered under an earlier generation of its authority', async () => {
    const server = await adopted()
    await wantServer(db, server)
    await answered(server, 'create', 'accepted')
    await retire(db, server)
    await age(server, 2)
    expect(await undone()).toEqual([])
  })

  it.each([null, 0, -1])('is asked for with an hour at the least, never %s', async (hours) => {
    const asked = await serve(() => attempt(db, `select * from public.ops_desires_undone($1)`, [hours]))
    expect(asked).toMatchObject({ ok: false, code: INVALID_PARAMETER_VALUE })
  })
})

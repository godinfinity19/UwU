import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, attempt, createUser, freshDatabase, readMigration } from './harness'
import { moveServer } from './ops-move'
import { asProvider, setLimits, settleAs, type Outcome } from './ops-orders'
import { reinstall, reportBehind } from './ops-report'

/**
 * A reinstall in the journal (migration 0048, ADR-209, W-220): the one command that wipes a server, reserved only once
 * its owner's return was approved, taken by the provider once in the server's generation, and the move it stands
 * between, cancelled only while it was not sent and rebuilt only once it was taken. Two reservations sent at once, and
 * a cancel sent with one, are raced on a real Postgres (`npm run runtime:test:postgres`).
 */

const CHECK_VIOLATION = '23514'
const NOT_IN_PREREQUISITE_STATE = '55000'
/** 42P13: a function made again under its name may not answer with other columns. */
const CHANGES_ITS_ANSWER = '42P13'
const MIGRATION = '0048_ops_reinstalls.sql'

type Reserved = { verdict: string; intent_id: number | null; claim_version: number | null }
type Authority = { stage: string; revision: number; generation: number }

/** The way to a server its customer holds, and has asked us to take back. */
const TO_APPROVED: [string, string][] = [
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
  ['drained', 'sealed'],
  ['access_revoked', 'customer_setup'],
  ['customer_host_verified', 'self_managed'],
  ['approve_restore', 'restore_approved'],
]
/** From a server the provider took the reinstall of to one the company runs again. */
const TO_MANAGED: [string, string][] = [
  ['reinstall_submitted', 'rebuilding'],
  ['reinstall_verified', 'verifying'],
  ['restored', 'ready_paused'],
  ['resume', 'managed'],
]

let db: PGlite
let orgId: string

/** Rust Ops' own role (0033, W-223). */
async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

const authorityOf = async (server: string): Promise<Authority> => {
  const res = await db.query<Authority>(`select stage, revision, generation from public.ops_allocations where server_id = $1`, [server])
  const authority = res.rows[0]
  if (!authority) throw new Error(`${server} is not in the journal`)
  return authority
}

/** The door the move belongs to, from the revision the server stands at. */
const move = async (server: string, event: string, to: string): Promise<string> =>
  moveServer(db, server, (await authorityOf(server)).revision, event, to)

async function walk(server: string, moves: [string, string][]): Promise<void> {
  for (const [event, to] of moves) {
    await reportBehind(db, server, (await authorityOf(server)).revision, event, to)
    const verdict = await move(server, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
  }
}

/** A server in the journal, taken to the stage its last move leads to. */
async function serverAfter(moves: [string, string][], order?: (server: string) => Promise<unknown>): Promise<string> {
  const made = await asServiceRole(db, () =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = made.rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  await order?.(server)
  await walk(server, moves)
  return server
}

/** The same, for a server its provider took the order of. */
const orderedServer = (moves: [string, string][]): Promise<string> =>
  serverAfter(moves, async (server) => settle(await reserve(server, 1, 1, 'create'), 'accepted'))

async function reserve(server: string, generation: number, attemptNo = 1, kind = 'reinstall'): Promise<Reserved> {
  const res = await ops(() =>
    db.query<Reserved>(`select verdict, intent_id, claim_version from public.ops_reserve($1, $2, $3, $4, 'ops-a', 120)`, [server, generation, kind, attemptNo]),
  )
  const reserved = res.rows[0]
  if (!reserved) throw new Error('ops_reserve returned no row')
  return reserved
}

const settle = (command: Reserved, outcome: Outcome, ref?: string): Promise<boolean> => settleAs(db, command, outcome, ref)

const dispatch = async (server: string, generation: number, attemptNo = 1): Promise<string | undefined> =>
  (
    await asProvider(db, () =>
      db.query<{ verdict: string }>(`select verdict from public.ops_dispatch_once($1, $2, 'reinstall', $3)`, [server, generation, attemptNo]),
    )
  ).rows[0]?.verdict

const intentsOf = async (server: string): Promise<{ generation: number; attempt: number; outcome: string }[]> =>
  (
    await db.query<{ generation: number; attempt: number; outcome: string }>(
      `select generation, attempt, outcome from public.ops_intents where server_id = $1 and kind = 'reinstall' order by generation, attempt`,
      [server],
    )
  ).rows

beforeAll(async () => {
  db = await freshDatabase()
  const user = await createUser(db, 'reinstall@example.com')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
})

afterAll(async () => {
  await db.close()
})

describe('a reinstall is reserved', () => {
  it('only for a server whose return was approved: at every other stage it is held, and nothing is written', async () => {
    const server = await serverAfter([])
    const stages: [string, string][] = [...TO_APPROVED, ...TO_MANAGED]
    for (const [event, to] of [['', 'managed'] as [string, string], ...stages]) {
      if (event !== '') await walk(server, [[event, to]])
      const { stage, generation } = await authorityOf(server)
      if (stage === 'restore_approved') continue
      expect({ stage, reserved: await reserve(server, generation, 20) }).toEqual({
        stage,
        reserved: { verdict: 'held', intent_id: null, claim_version: null },
      })
    }
    // the walk's own, which the rebuild stood on
    expect(await intentsOf(server)).toEqual([{ generation: 3, attempt: 1, outcome: 'accepted' }])
  })

  it('under the generation the customer held the server under, one at a time, and again after a refusal', async () => {
    const server = await serverAfter(TO_APPROVED)
    expect((await reserve(server, 2)).verdict).toBe('stale')
    const first = await reserve(server, 3)
    expect(first.verdict).toBe('reserved')
    expect((await reserve(server, 3)).verdict).toBe('taken')
    expect((await reserve(server, 3, 2)).verdict).toBe('busy')
    expect(await settle(first, 'refused')).toBe(true)
    const second = await reserve(server, 3, 2)
    expect(second.verdict).toBe('reserved')
    expect(await settle(second, 'accepted', '9002')).toBe(true)
    // the provider took one: another would wipe the server that is being set up
    expect((await reserve(server, 3, 3)).verdict).toBe('done')
  })

  it('once for each time the server comes back: the next return is another generation’s', async () => {
    const server = await serverAfter([...TO_APPROVED, ...TO_MANAGED, ...TO_APPROVED])
    const { generation } = await authorityOf(server)
    expect(generation).toBe(6)
    const again = await reserve(server, generation)
    expect(again.verdict).toBe('reserved')
    expect(await settle(again, 'accepted', '9002')).toBe(true)
    expect(await intentsOf(server)).toEqual([
      { generation: 3, attempt: 1, outcome: 'accepted' },
      { generation: 6, attempt: 1, outcome: 'accepted' },
    ])
  })

  it('and never twice under one generation, not even by the owner’s own hand', async () => {
    const server = await serverAfter(TO_APPROVED)
    expect(await settle(await reserve(server, 3), 'accepted', '9002')).toBe(true)
    const byHand = await attempt(
      db,
      `insert into public.ops_intents (org_id, server_id, generation, kind, attempt, outcome, provider_ref, holder, leased_until, settled_at)
       values ($1, $2, 3, 'reinstall', 2, 'accepted', '9002', 'hand', now(), now())`,
      [orgId, server],
    )
    expect(byHand).toMatchObject({ ok: false, code: '23505' })
  })

  it('and leaves an order and an end what they were: once in the server’s life, whatever its generation', async () => {
    const server = await serverAfter([])
    const order = await reserve(server, 1, 1, 'create')
    expect(await settle(order, 'accepted', '9002')).toBe(true)
    await walk(server, TO_APPROVED)
    expect((await reserve(server, 3, 1, 'create')).verdict).toBe('done')
    // not even by the owner's own hand
    const byHand = await attempt(
      db,
      `insert into public.ops_intents (org_id, server_id, generation, kind, attempt, outcome, provider_ref, holder, leased_until, settled_at)
       values ($1, $2, 3, 'create', 2, 'accepted', '9003', 'hand', now(), now())`,
      [orgId, server],
    )
    expect(byHand).toMatchObject({ ok: false, code: '23505' })
  })
})

describe('a reinstall is dispatched', () => {
  beforeAll(() => setLimits(db))

  it('once, for a live reservation of its own generation', async () => {
    const server = await orderedServer(TO_APPROVED)
    expect(await dispatch(server, 3)).toBe('unreserved')
    await reserve(server, 3)
    expect(await dispatch(server, 3)).toBe('dispatch')
    expect(await dispatch(server, 3)).toBe('repeat')
  })

  // the journal's moves are held while a reinstall is open, so only a hand that turned the guard off can stand here:
  // the last look before the one act nobody can take back
  it('never for a server that is not on its way back any more, whoever moved it', async () => {
    const server = await serverAfter(TO_APPROVED)
    await reserve(server, 3)
    await db.exec('alter table public.ops_allocations disable trigger user')
    try {
      await db.query(`update public.ops_allocations set stage = 'self_managed' where server_id = $1`, [server])
      expect(await dispatch(server, 3)).toBe('stale')
    } finally {
      await db.exec('alter table public.ops_allocations enable trigger user')
    }
    expect((await db.query(`select 1 from public.ops_dispatches d join public.ops_intents i on i.id = d.intent_id where i.server_id = $1`, [server])).rows).toEqual([])
  })
})

describe('the way back to the customer', () => {
  it('is open until a reinstall may have been sent, and closed for good once the provider took one', async () => {
    const server = await serverAfter(TO_APPROVED)
    const first = await reserve(server, 3)
    expect(await move(server, 'cancel', 'self_managed')).toBe('unsettled')
    expect(await settle(first, 'unknown')).toBe(true)
    expect(await move(server, 'cancel', 'self_managed')).toBe('unsettled')
    expect(await settle(first, 'refused')).toBe(true)
    expect(await move(server, 'cancel', 'self_managed')).toBe('moved')

    // asked for again: a return called off leaves a new generation, so nothing planned for it is sent, and what was
    // refused under it is not counted against this one
    expect(await move(server, 'approve_restore', 'restore_approved')).toBe('moved')
    expect((await reserve(server, 3, 2)).verdict).toBe('stale')
    const second = await reserve(server, 4)
    expect(await settle(second, 'accepted', '9002')).toBe(true)
    expect(await move(server, 'cancel', 'self_managed')).toBe('sent')
    expect(await authorityOf(server)).toMatchObject({ stage: 'restore_approved', generation: 4 })
  })

  it('is not held by a command that wipes nothing', async () => {
    const server = await serverAfter(TO_APPROVED)
    expect((await reserve(server, 3, 1, 'cancel')).verdict).toBe('reserved')
    expect(await move(server, 'cancel', 'self_managed')).toBe('moved')
  })
})

describe('a rebuild', () => {
  it('begins only once the provider took a reinstall under this generation', async () => {
    const server = await serverAfter(TO_APPROVED)
    const beside = await serverAfter(TO_APPROVED)
    await reinstall(db, beside)
    expect(await move(server, 'reinstall_submitted', 'rebuilding')).toBe('unsent')
    const first = await reserve(server, 3)
    expect(await move(server, 'reinstall_submitted', 'rebuilding')).toBe('unsent')
    expect(await settle(first, 'unknown')).toBe(true)
    expect(await move(server, 'reinstall_submitted', 'rebuilding')).toBe('unsent')
    expect(await settle(first, 'accepted', '9002')).toBe(true)
    expect(await move(server, 'reinstall_submitted', 'rebuilding')).toBe('moved')
  })

  it('does not stand on the reinstall of an earlier return', async () => {
    const server = await serverAfter([...TO_APPROVED, ...TO_MANAGED, ...TO_APPROVED])
    expect(await move(server, 'reinstall_submitted', 'rebuilding')).toBe('unsent')
  })

  it('goes on after a person looked at it, on the reinstall it began with', async () => {
    const server = await serverAfter([...TO_APPROVED, ['reinstall_submitted', 'rebuilding'], ['rebuild_failed', 'needs_review_rebuilding']])
    expect(await move(server, 'resume_from_review', 'rebuilding')).toBe('moved')
  })

  it('holds the owner’s hand to the same, until the hand writes how the reinstall ended on its own row', async () => {
    const server = await serverAfter(TO_APPROVED)
    const byHand = (stage: string) =>
      attempt(db, `update public.ops_allocations set stage = $2, revision = revision + 1 where server_id = $1`, [server, stage])
    expect(await byHand('rebuilding')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    const first = await reserve(server, 3)
    expect(await byHand('self_managed')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    await db.query(`update public.ops_intents set outcome = 'accepted', settled_at = now() where id = $1`, [first.intent_id])
    expect(await byHand('self_managed')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await byHand('rebuilding')).toMatchObject({ ok: true })
  })
})

describe('migration 0048 itself', () => {
  it('refuses to run before 0047, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0046_engine_keys_server_only.sql' })
    await expect(early.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: NOT_IN_PREREQUISITE_STATE })
    await early.exec('rollback')
    const kinds = await early.query<{ kinds: string }>(
      `select pg_get_constraintdef(oid) as kinds from pg_constraint where conname = 'ops_intents_kind_check'`,
    )
    await early.close()
    expect(kinds.rows[0]?.kinds).not.toContain('reinstall')
  }, 60_000)

  it('runs twice, over a journal in use, and keeps every row', async () => {
    const own = await freshDatabase({ through: MIGRATION })
    const { id } = await createUser(own, 'twice@example.com')
    await own.query(
      `with made as (
         insert into public.managed_servers (org_id, provider)
         select m.org_id, 'contabo' from public.memberships m where m.user_id = $1 returning id)
       select public.ops_adopt(id) from made`,
      [id],
    )
    await own.query(`select r.* from public.ops_allocations a, lateral public.ops_reserve(a.server_id, 1, 'create', 1, 'ops-a', 120) r`)
    const kept = async () => (await own.query(`select * from public.ops_intents order by id`)).rows
    const before = await kept()
    await own.exec(readMigration(MIGRATION))
    expect(await kept()).toEqual(before)
    expect(before).toHaveLength(1)
    await own.close()
  }, 60_000)

  it('is refused over a journal whose orders are held to their terms, so its older door never comes back', async () => {
    await expect(db.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: CHANGES_ITS_ANSWER })
    await db.exec('rollback')
  })

  it('reads the servers at a stage through an index, since two lists ask for them every minute (W-258)', async () => {
    await db.exec('set enable_seqscan = off')
    try {
      const plan = await db.query<Record<string, string>>(
        `explain select a.server_id from public.ops_allocations a where a.stage = any(array['restore_approved']) order by a.server_id limit 101`,
      )
      expect(plan.rows.map((row) => Object.values(row)[0]).join('\n')).toContain('idx_ops_allocations_stage')
    } finally {
      await db.exec('reset enable_seqscan')
    }
  })
})

import { randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { moveServer } from './ops-move'
import { asProvider } from './ops-orders'
import { bootHost, hostSeen, reportBehind } from './ops-report'

/**
 * A server its provider reinstalled goes on only once its new host was seen (migration 0050, ADR-220, W-220 (٣)): the
 * token its reinstall carries is given to nothing else, so whoever brings it is the system that was installed. The
 * journal keeps that it came, and holds the two moves that say the rebuild worked until it did.
 */

const CHECK_VIOLATION = '23514'
const PERMISSION_DENIED = '42501'
const NOT_IN_PREREQUISITE_STATE = '55000'
const MIGRATION = '0050_ops_rebuilds.sql'

type Move = readonly [event: string, to: string]

const TO_APPROVED: readonly Move[] = [
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
  ['drained', 'sealed'],
  ['access_revoked', 'customer_setup'],
  ['customer_host_verified', 'self_managed'],
  ['approve_restore', 'restore_approved'],
]
const TO_REBUILDING: readonly Move[] = [...TO_APPROVED, ['reinstall_submitted', 'rebuilding']]
const TO_VERIFYING: readonly Move[] = [...TO_REBUILDING, ['reinstall_verified', 'verifying']]
/** The freeze and the revoked access grew it on the way out; nothing grows it until the owner resumes. */
const REBUILT_GENERATION = 3

let db: PGlite
let user: TestUser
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

const authorityOf = async (server: string): Promise<{ stage: string; revision: number } | undefined> =>
  (await db.query<{ stage: string; revision: number }>(`select stage, revision from public.ops_allocations where server_id = $1`, [server])).rows[0]

/** The door the move belongs to, from the revision the server stands at. */
const move = async (server: string, event: string, to: string): Promise<string> =>
  moveServer(db, server, (await authorityOf(server))?.revision ?? null, event, to)

/** A server in the journal, taken along `moves` with what each stands on. */
async function serverAfter(moves: readonly Move[]): Promise<string> {
  const made = await asServiceRole(db, () =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = made.rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  for (const [index, [event, to]] of moves.entries()) {
    await reportBehind(db, server, index, event, to)
    const verdict = await move(server, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
  }
  return server
}

/** The token a reinstall carries, opened by the program that sends it. */
async function tokenFor(server: string, generation = REBUILT_GENERATION): Promise<string> {
  const opened = await asProvider(db, () =>
    db.query<{ verdict: string; token: string | null }>(`select * from public.ops_agent_open($1, $2, 60)`, [server, generation]),
  )
  const { verdict, token } = opened.rows[0] ?? {}
  if (!token) throw new Error(`no token: ${verdict}`)
  return token
}

const newKey = (): string => randomBytes(32).toString('hex')

async function bring(server: string, token: string, key = newKey()): Promise<string | undefined> {
  const res = await asServiceRole(db, () => db.query<{ verdict: string }>(`select verdict from public.ops_agent_enroll($1, $2, $3)`, [server, token, key]))
  return res.rows[0]?.verdict
}

const heardAt = async (server: string): Promise<(Date | null)[]> =>
  (await db.query<{ heard_at: Date | null }>(`select heard_at from public.ops_agents where server_id = $1 order by opened_at`, [server])).rows.map((row) => row.heard_at)

/** The server's tokens, past their time. */
const expire = (server: string) =>
  db.query(`update public.ops_agents set opened_at = now() - interval '2 hours', expires_at = now() - interval '1 second' where server_id = $1`, [server])

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'rebuilds@example.test')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
}, 60_000)

afterAll(async () => db.close())

describe('a host is heard', () => {
  it('when it brings its token before it may be let in, and the first time is kept', async () => {
    const server = await serverAfter(TO_REBUILDING)
    const token = await tokenFor(server)
    expect(await hostSeen(db, server)).toBe('unseen')
    expect(await bring(server, token)).toBe('later')
    expect(await hostSeen(db, server)).toBe('heard')
    const [first] = await heardAt(server)
    expect(first).not.toBeNull()
    expect(await bring(server, token)).toBe('later')
    expect(await heardAt(server)).toEqual([first])
  })

  it('and by nothing but that token: not a wrong one, not one replaced, not one past its time', async () => {
    const server = await serverAfter(TO_REBUILDING)
    const replaced = await tokenFor(server)
    const token = await tokenFor(server)
    expect(await bring(server, newKey())).toBe('unknown')
    expect(await bring(server, replaced)).toBe('ended')
    expect(await hostSeen(db, server)).toBe('unseen')
    await expire(server)
    // told to come later, since a person may still give the token its day (0051); never remembered as come
    expect(await bring(server, token)).toBe('later')
    expect(await hostSeen(db, server)).toBe('unseen')
    expect(await heardAt(server)).toEqual([null, null])
  })

  it('no longer once its token ran out or was replaced, since it can never be let in on it', async () => {
    const late = await serverAfter(TO_REBUILDING)
    expect(await bootHost(db, late)).toBe('later')
    await expire(late)
    expect(await hostSeen(db, late)).toBe('unseen')

    const replaced = await serverAfter(TO_REBUILDING)
    expect(await bootHost(db, replaced)).toBe('later')
    await tokenFor(replaced)
    expect(await hostSeen(db, replaced)).toBe('unseen')
  })

  it('under the generation it was installed in, and for its own server only', async () => {
    const server = await serverAfter([])
    const beside = await serverAfter(TO_REBUILDING)
    const token = await tokenFor(server, 1)
    for (const [event, to] of TO_APPROVED.slice(0, 2)) {
      await reportBehind(db, server, (await authorityOf(server))?.revision ?? 0, event, to)
      expect(await move(server, event, to)).toBe('moved')
    }
    // a token of the generation before: its host waits for the handover to be called off, and no rebuild stands on it
    expect(await bring(server, token)).toBe('later')
    expect(await hostSeen(db, server)).toBe('unseen')
    expect(await hostSeen(db, beside)).toBe('unseen')
  })

  it('never while a host let in before it still stands: old access nobody ended is for a person to find', async () => {
    const server = await serverAfter(TO_REBUILDING)
    expect(await bootHost(db, server)).toBe('later')
    await db.query(
      `insert into public.ops_agents (server_id, org_id, generation, token_hash, opened_at, expires_at, public_key, enrolled_at)
       values ($1, $2, 1, $3, now() - interval '9 days', now() - interval '8 days', $4, now() - interval '9 days')`,
      [server, orgId, newKey(), newKey()],
    )
    expect(await hostSeen(db, server)).toBe('unseen')
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('unseen')
  })

  it('and is let in at its first asking where the server is the company’s, with nothing to wait for', async () => {
    const server = await serverAfter(TO_VERIFYING)
    expect(await bootHost(db, server)).toBe('enrolled')
    expect(await hostSeen(db, server)).toBe('let_in')
    expect((await heardAt(server)).at(-1)).toBeNull()
  })
})

describe('a rebuild', () => {
  it('is verified only once its new host was heard', async () => {
    const server = await serverAfter(TO_REBUILDING)
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('unseen')
    const token = await tokenFor(server)
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('unseen')
    expect(await authorityOf(server)).toEqual({ stage: 'rebuilding', revision: TO_REBUILDING.length })
    expect(await bring(server, token)).toBe('later')
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('moved')
  })

  it('is restored only once that host was let in', async () => {
    const server = await serverAfter(TO_REBUILDING)
    const token = await tokenFor(server)
    const key = newKey()
    expect(await bring(server, token, key)).toBe('later')
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('moved')
    expect(await move(server, 'restored', 'ready_paused')).toBe('unseen')
    expect(await bring(server, token, key)).toBe('enrolled')
    expect(await move(server, 'restored', 'ready_paused')).toBe('moved')
  })

  it('goes to a person, and back to where it stood, on nothing', async () => {
    const server = await serverAfter(TO_REBUILDING)
    expect(await move(server, 'rebuild_failed', 'needs_review_rebuilding')).toBe('moved')
    expect(await move(server, 'resume_from_review', 'rebuilding')).toBe('moved')
    expect(await bootHost(db, server)).toBe('later')
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('moved')
    expect(await move(server, 'restore_failed', 'needs_review_verifying')).toBe('moved')
    await expire(server)
    // the diagram draws `verifying` from a review too, which claims nothing of the host
    expect(await move(server, 'resume_from_review', 'verifying')).toBe('moved')
    expect(await move(server, 'restored', 'ready_paused')).toBe('unseen')
  })

  it('holds the owner’s hand to the same', async () => {
    const server = await serverAfter(TO_REBUILDING)
    const byHand = (stage: string) =>
      attempt(db, `update public.ops_allocations set stage = $2, revision = revision + 1 where server_id = $1`, [server, stage])
    expect(await byHand('verifying')).toMatchObject({ ok: false, code: CHECK_VIOLATION, error: expect.stringContaining('before the host its reinstall installed was seen') })
    expect(await bootHost(db, server)).toBe('later')
    expect(await byHand('verifying')).toMatchObject({ ok: true })
    expect(await byHand('ready_paused')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await bootHost(db, server)).toBe('enrolled')
    expect(await byHand('ready_paused')).toMatchObject({ ok: true })
  })
})

describe('how long a server has stood where it does', () => {
  const movedAgo = async (server: string): Promise<number> =>
    (await db.query<{ hours: number }>(
      `select round(extract(epoch from now() - moved_at) / 3600)::int as hours from public.ops_allocations where server_id = $1`,
      [server],
    )).rows[0]?.hours ?? NaN
  /** Under 0033's own trigger any update is a move of now, so the hours are written past it. */
  const longAgo = (server: string) =>
    db.exec(`set session_replication_role = replica;
      update public.ops_allocations set moved_at = now() - interval '9 hours' where server_id = '${server}';
      set session_replication_role = origin`)

  it('begins again with every move, the door’s and a hand’s, and with no word that moved nothing', async () => {
    const server = await serverAfter(TO_REBUILDING)
    expect(await movedAgo(server)).toBe(0)
    await longAgo(server)
    // a word that moves nothing leaves the clock running
    expect(await move(server, 'reinstall_verified', 'verifying')).toBe('unseen')
    expect(await movedAgo(server)).toBe(9)
    expect(await move(server, 'rebuild_failed', 'needs_review_rebuilding')).toBe('moved')
    expect(await movedAgo(server)).toBe(0)
    await longAgo(server)
    await db.query(`update public.ops_allocations set stage = 'rebuilding', revision = revision + 1 where server_id = $1`, [server])
    expect(await movedAgo(server)).toBe(0)
  })
})

describe('who may ask what was seen', () => {
  it('is Rust Ops alone, and it still reads no token and no key', async () => {
    const server = await serverAfter(TO_REBUILDING)
    const sql = `select public.ops_host_seen($1)`
    expect(await ops(() => attempt(db, sql, [server]))).toMatchObject({ ok: true })
    expect(await ops(() => attempt(db, `select heard_at from public.ops_agents`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    for (const asked of [
      await asServiceRole(db, () => attempt(db, sql, [server])),
      await asUser(db, user, () => attempt(db, sql, [server])),
      await asAnon(db, () => attempt(db, sql, [server])),
    ]) {
      expect(asked).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })
})

describe('migration 0050 itself', () => {
  it('refuses to run before 0048, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0047_ops_agents.sql' })
    await expect(early.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: NOT_IN_PREREQUISITE_STATE })
    await early.exec('rollback')
    const column = await early.query(`select 1 from information_schema.columns where table_name = 'ops_agents' and column_name = 'heard_at'`)
    await early.close()
    expect(column.rows).toEqual([])
  }, 60_000)

  it('runs twice, over a journal in use, and keeps who was heard', async () => {
    const server = await serverAfter(TO_REBUILDING)
    await bootHost(db, server)
    const before = await db.query(`select * from public.ops_agents order by id`)
    await db.exec(readMigration(MIGRATION))
    expect((await db.query(`select * from public.ops_agents order by id`)).rows).toEqual(before.rows)
    expect(await hostSeen(db, server)).toBe('heard')
  })
})

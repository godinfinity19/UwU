import { readFileSync } from 'node:fs'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Who holds each server Rust Ops manages, kept beside its generation (migration 0039, ADR-182, W-220): the stage of the
 * server's authority and its revision, on the server's allocation, moved only along the plan's diagram
 * (`NewVisionRust/MASTER-PLAN.md` §6), by Rust Ops, through one door, every move kept. The diagram is read from the
 * file Rust Ops' machine is tested against (`runtime/ops/tests/authority.rs`), so the machine and the journal cannot
 * draw two diagrams; two moves sent at once were raced on a real Postgres (`npm run runtime:test:postgres`).
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const CHECK_VIOLATION = '23514'

type Move = { from_stage: string; event: string; to_stage: string; grows: number }

const DIAGRAM: Move[] = readFileSync(new URL('../../../../runtime/ops/tests/contract/authority/moves.txt', import.meta.url), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => {
    const [from_stage = '', event = '', to_stage = '', grows = ''] = line.split(/\s+/)
    return { from_stage, event, to_stage, grows: Number(grows) }
  })

const byWords = (a: Move, b: Move): number =>
  `${a.from_stage} ${a.event} ${a.to_stage}`.localeCompare(`${b.from_stage} ${b.event} ${b.to_stage}`)

const STAGES = [...new Set(DIAGRAM.flatMap((move) => [move.from_stage, move.to_stage]))].sort()

/** The longest loop the plan allows: hand over, cancel, hand over for real, restore, resume. */
const LONGEST_LOOP: [string, string][] = [
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
  ['cancel', 'managed'],
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
  ['drained', 'sealed'],
  ['access_revoked', 'customer_setup'],
  ['customer_host_verified', 'self_managed'],
  ['approve_restore', 'restore_approved'],
  ['reinstall_submitted', 'rebuilding'],
  ['reinstall_verified', 'verifying'],
  ['restored', 'ready_paused'],
  ['resume', 'managed'],
]

let db: PGlite
let user: TestUser
let orgId: string
let otherOrgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

/** Rust Ops' own role (0033, W-223). */
async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

async function orgOf(person: TestUser): Promise<string> {
  const res = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [person.id])
  return res.rows[0]?.org_id ?? ''
}

/** A server of the organization, not yet in the journal. */
async function newServer(): Promise<string> {
  const res = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const id = res.rows[0]?.id
  if (!id) throw new Error('managed_servers insert returned no id')
  return id
}

/** A server in the journal, managed, at revision 0 and generation 1. */
async function adopted(): Promise<string> {
  const server = await newServer()
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  return server
}

/** The door, called as Rust Ops. */
async function move(server: string, seen: number | null, event: string | null, to: string | null): Promise<string> {
  const res = await ops(() => db.query<{ verdict: string }>(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, seen, event, to]))
  const verdict = res.rows[0]?.verdict
  if (!verdict) throw new Error('ops_move returned no verdict')
  return verdict
}

/** The moves given, in order, each from the revision the one before left. */
async function walk(server: string, moves: [string, string][]): Promise<void> {
  for (const [index, [event, to]] of moves.entries()) {
    const verdict = await move(server, index, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to} at revision ${index}: ${verdict}`)
  }
}

type Authority = { stage: string; revision: number; generation: number }

const authorityOf = async (server: string): Promise<Authority | undefined> =>
  (
    await serve(() =>
      db.query<Authority>(`select stage, revision, generation from public.ops_allocations where server_id = $1`, [server]),
    )
  ).rows[0]

type KeptMove = { org_id: string; revision: number; event: string; from_stage: string; to_stage: string; generation: number }

const movesOf = async (server: string): Promise<KeptMove[]> =>
  (
    await serve(() =>
      db.query<KeptMove>(
        `select org_id, revision, event, from_stage, to_stage, generation from public.ops_authority_moves
          where server_id = $1 order by revision`,
        [server],
      ),
    )
  ).rows

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'authority@example.com')
  orgId = await orgOf(user)
  // a second organization, so a move filed under the wrong one shows
  otherOrgId = await orgOf(await createUser(db, 'elsewhere@example.com'))
})

afterAll(async () => {
  await db.close()
})

describe('the diagram the journal holds', () => {
  it('draws the moves Rust Ops’ machine draws, and no other', async () => {
    const held = await db.query<Move>(`select from_stage, event, to_stage, grows from public.ops_authority_edges()`)
    expect(held.rows.toSorted(byWords)).toEqual(DIAGRAM.toSorted(byWords))
  })

  it('names fourteen stages, and a server is at one of them, even by its owner’s direct write', async () => {
    expect(STAGES).toHaveLength(14)
    const server = await adopted()
    for (const stage of STAGES) {
      const set = await attempt(db, `update public.ops_allocations set stage = $2, revision = revision + 1 where server_id = $1`, [server, stage])
      expect(set, stage).toMatchObject({ ok: true })
    }
    for (const stage of ['paused', 'Managed', 'needs_review', '']) {
      const set = await attempt(db, `update public.ops_allocations set stage = $2, revision = revision + 1 where server_id = $1`, [server, stage])
      expect(set, stage).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
  })
})

describe('a server adopted into the journal', () => {
  it('starts managed, at revision 0, with no move kept', async () => {
    const server = await adopted()
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
    expect(await movesOf(server)).toEqual([])
  })
})

describe('a move through the door', () => {
  it('follows the diagram from the revision its caller saw, grows the generation where the diagram does, and is kept', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP)
    // intake frozen twice, a cancel before the irreversible point, access revoked, a resume: five fresh authorities
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 13, generation: 6 })
    const kept = await movesOf(server)
    expect(kept.map((m) => [m.revision, m.event, m.to_stage, m.generation])).toEqual([
      [1, 'request_handover', 'handover_requested', 1],
      [2, 'intake_frozen', 'draining', 2],
      [3, 'cancel', 'managed', 3],
      [4, 'request_handover', 'handover_requested', 3],
      [5, 'intake_frozen', 'draining', 4],
      [6, 'drained', 'sealed', 4],
      [7, 'access_revoked', 'customer_setup', 5],
      [8, 'customer_host_verified', 'self_managed', 5],
      [9, 'approve_restore', 'restore_approved', 5],
      [10, 'reinstall_submitted', 'rebuilding', 5],
      [11, 'reinstall_verified', 'verifying', 5],
      [12, 'restored', 'ready_paused', 5],
      [13, 'resume', 'managed', 6],
    ])
    expect(kept.map((m) => m.from_stage)).toEqual(['managed', ...kept.slice(0, -1).map((m) => m.to_stage)])
    expect(new Set(kept.map((m) => m.org_id))).toEqual(new Set([orgId]))
  })

  it('takes every move the diagram draws, from the stage it starts at', async () => {
    for (const edge of DIAGRAM) {
      const server = await adopted()
      await db.query(`update public.ops_allocations set stage = $2, revision = 1 where server_id = $1`, [server, edge.from_stage])
      expect(await move(server, 1, edge.event, edge.to_stage), `${edge.from_stage} ${edge.event}`).toBe('moved')
      expect(await authorityOf(server)).toEqual({ stage: edge.to_stage, revision: 2, generation: 1 + edge.grows })
    }
  })

  it('is stale from a revision that moved since, or one never reached, and moves nothing', async () => {
    const server = await adopted()
    expect(await move(server, 1, 'request_handover', 'handover_requested')).toBe('stale')
    expect(await move(server, null, 'request_handover', 'handover_requested')).toBe('stale')
    expect(await move(server, 0, 'request_handover', 'handover_requested')).toBe('moved')
    // a second owner who read revision 0 too
    expect(await move(server, 0, 'request_handover', 'handover_requested')).toBe('stale')
    expect(await move(server, 0, 'cancel', 'managed')).toBe('stale')
    expect(await authorityOf(server)).toEqual({ stage: 'handover_requested', revision: 1, generation: 1 })
    expect(await movesOf(server)).toHaveLength(1)
  })

  it('is unadopted for a server not in the journal, and keeps nothing', async () => {
    const stranger = await newServer()
    expect(await move(stranger, 0, 'request_handover', 'handover_requested')).toBe('unadopted')
    expect(await movesOf(stranger)).toEqual([])
  })

  it('refuses a move the diagram does not draw, by name, and moves nothing', async () => {
    const server = await adopted()
    const tried = (event: string | null, to: string | null) =>
      ops(() => attempt(db, `select public.ops_move($1, 0, $2, $3)`, [server, event, to]))
    // Root without the handover, a move that skips its stages, and words the diagram does not use
    for (const [event, to] of [
      ['access_revoked', 'customer_setup'],
      ['request_handover', 'self_managed'],
      ['teleport', 'self_managed'],
      [null, 'handover_requested'],
      ['request_handover', null],
    ]) {
      expect(await tried(event ?? null, to ?? null), `${event} to ${to}`).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
    expect(await movesOf(server)).toEqual([])
  })

  it('takes the server back only through a verified rebuild, and refuses a cancel past the irreversible point', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(3, 8))
    expect(await authorityOf(server)).toEqual({ stage: 'self_managed', revision: 5, generation: 3 })
    for (const [event, to] of [
      ['resume', 'managed'],
      ['cancel', 'managed'],
      ['restored', 'ready_paused'],
      ['reinstall_submitted', 'rebuilding'],
    ]) {
      const tried = await ops(() => attempt(db, `select public.ops_move($1, 5, $2, $3)`, [server, event, to]))
      expect(tried, `${event} to ${to}`).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
    expect(await authorityOf(server)).toEqual({ stage: 'self_managed', revision: 5, generation: 3 })
  })

  it('fences every reservation of the generation that intake was frozen under', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 2))
    const reserve = (generation: number) =>
      ops(() =>
        db.query<{ verdict: string }>(`select verdict from public.ops_reserve($1, $2, 'create', 1, 'ops-a', 120)`, [server, generation]),
      )
    expect((await reserve(1)).rows).toEqual([{ verdict: 'stale' }])
    expect((await reserve(2)).rows).toEqual([{ verdict: 'reserved' }])
  })

  it('reads an advance outside the diagram as a move too, so the revision read before it is stale', async () => {
    const server = await adopted()
    await ops(() => db.query(`select public.ops_advance($1, 1)`, [server]))
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 1, generation: 2 })
    expect(await move(server, 0, 'request_handover', 'handover_requested')).toBe('stale')
    expect(await move(server, 1, 'request_handover', 'handover_requested')).toBe('moved')
  })
})

describe('the authority the table holds', () => {
  it('only moves forward, even by its owner’s direct write', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 1))
    const write = (set: string) => attempt(db, `update public.ops_allocations set ${set} where server_id = $1`, [server])
    expect(await write('revision = revision - 1')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await write(`stage = 'draining'`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await write('generation = generation + 1')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await write('revision = -1')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await authorityOf(server)).toEqual({ stage: 'handover_requested', revision: 1, generation: 1 })
  })
})

describe('the moves the journal keeps', () => {
  it('belong to a server in the journal, under its own organization, and keep it there', async () => {
    const insert = (server: string, org: string) =>
      attempt(
        db,
        `insert into public.ops_authority_moves (server_id, org_id, revision, event, from_stage, to_stage, generation)
         values ($1, $2, 1, 'request_handover', 'managed', 'handover_requested', 1)`,
        [server, org],
      )
    expect(await insert(await newServer(), orgId)).toMatchObject({ ok: false, code: '23503' })
    const server = await adopted()
    expect(await insert(server, otherOrgId)).toMatchObject({ ok: false, code: '23503' })
    await walk(server, LONGEST_LOOP.slice(0, 1))
    // a restricting key answers 23001, a missing parent 23503
    expect(await attempt(db, `delete from public.ops_allocations where server_id = $1`, [server])).toMatchObject({ ok: false, code: '23001' })
  })
})

describe('who reaches the authority', () => {
  it('lets Rust Ops move a server through the door and read every move, and write neither directly', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 1))
    const read = await ops(() => db.query(`select revision, event from public.ops_authority_moves where server_id = $1`, [server]))
    expect(read.rows).toEqual([{ revision: 1, event: 'request_handover' }])
    for (const sql of [
      `update public.ops_allocations set stage = 'managed', revision = revision + 1 where server_id = $1`,
      `insert into public.ops_authority_moves (server_id, org_id, revision, event, from_stage, to_stage, generation)
       select server_id, org_id, 2, 'cancel', 'handover_requested', 'managed', 2 from public.ops_allocations where server_id = $1`,
      `update public.ops_authority_moves set event = 'cancel' where server_id = $1`,
      `delete from public.ops_authority_moves where server_id = $1`,
      `select * from public.ops_authority_edges() where $1::uuid is not null`,
    ]) {
      expect(await ops(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('lets the server read a stage and its moves, and move nothing, not even through the door', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 1))
    expect(await movesOf(server)).toHaveLength(1)
    for (const sql of [
      `select public.ops_move($1, 1, 'cancel', 'managed')`,
      `update public.ops_allocations set stage = 'managed', revision = revision + 1 where server_id = $1`,
      `delete from public.ops_authority_moves where server_id = $1`,
      `select * from public.ops_authority_edges() where $1::uuid is not null`,
    ]) {
      expect(await serve(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('lets no page or visitor call the door, read a move or read the diagram', async () => {
    const server = await adopted()
    for (const as of [<T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      for (const sql of [
        `select public.ops_move($1, 0, 'request_handover', 'handover_requested')`,
        `select * from public.ops_authority_moves where server_id = $1`,
        `select * from public.ops_authority_edges() where $1::uuid is not null`,
      ]) {
        expect(await as(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    }
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
  })
})

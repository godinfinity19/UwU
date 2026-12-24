import { readFileSync } from 'node:fs'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { moveServer } from './ops-move'
import { reportBehind } from './ops-report'

/**
 * Who holds each server Rust Ops manages, kept beside its generation (migration 0039, ADR-182, W-220): the stage of the
 * server's authority and its revision, on the server's allocation, moved only along the plan's diagram
 * (`NewVisionRust/MASTER-PLAN.md` §6), by Rust Ops, through one door, every move kept. The diagram is read from the
 * file Rust Ops' machine is tested against (`runtime/ops/tests/authority.rs`), so the machine and the journal cannot
 * draw two diagrams; two moves sent at once were raced on a real Postgres (`npm run runtime:test:postgres`). Since
 * migration 0040 (W-256) the row itself takes no other change, whoever writes it, and no door grows a generation the
 * diagram does not grow. Since migration 0041 (W-257) a server is sealed, or handed to its customer, only once every
 * command reserved for it has settled, counted from the journal's own intents; since migration 0042 the freeze, the
 * seal and a drain's review stand on what the product reported (`ops-reports.test.ts`), which a walk here reports first.
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const CHECK_VIOLATION = '23514'
const UNDEFINED_FUNCTION = '42883'
const NOT_IN_PREREQUISITE_STATE = '55000'

type Move = { from_stage: string; event: string; to_stage: string; grows: number }
type Drawn = Move & { whose: string }

const DRAWN: Drawn[] = readFileSync(new URL('../../../../runtime/ops/tests/contract/authority/moves.txt', import.meta.url), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => {
    const [from_stage = '', event = '', to_stage = '', grows = '', whose = ''] = line.split(/\s+/)
    return { from_stage, event, to_stage, grows: Number(grows), whose }
  })
const DIAGRAM: Move[] = DRAWN.map(({ from_stage, event, to_stage, grows }) => ({ from_stage, event, to_stage, grows }))

const byWords = (a: Move, b: Move): number =>
  `${a.from_stage} ${a.event} ${a.to_stage}`.localeCompare(`${b.from_stage} ${b.event} ${b.to_stage}`)

const STAGES = [...new Set(DIAGRAM.flatMap((move) => [move.from_stage, move.to_stage]))].sort()

/** The fewest moves that take a server from the stage given to each stage it reaches, in the diagram's own order. */
function pathsFrom(start: string): Map<string, [string, string][]> {
  const paths = new Map<string, [string, string][]>([[start, []]])
  const queue = [start]
  // each stage enters the queue once, so the walk ends after the fourteen
  for (let from = queue.shift(); from !== undefined; from = queue.shift()) {
    for (const edge of DIAGRAM) {
      if (edge.from_stage !== from || paths.has(edge.to_stage)) continue
      paths.set(edge.to_stage, [...(paths.get(from) ?? []), [edge.event, edge.to_stage]])
      queue.push(edge.to_stage)
    }
  }
  return paths
}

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

/** The door the move belongs to. */
const move = (server: string, seen: number | null, event: string | null, to: string | null): Promise<string> => moveServer(db, server, seen, event, to)

/** The moves given, in order, each from the revision the one before left, the product reporting what each stands on first. */
async function walk(server: string, moves: [string, string][]): Promise<void> {
  for (const [index, [event, to]] of moves.entries()) {
    await reportBehind(db, server, index, event, to)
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

/** The tables' owner's own hand on a server's allocation, as in the SQL Editor. */
const byHand = (server: string, set: string) => attempt(db, `update public.ops_allocations set ${set} where server_id = $1`, [server])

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

type Reserved = { verdict: string; intent_id: number | null; claim_version: number | null }

/** A command Rust Ops reserves for a server under a generation, through 0033's door. */
async function reserve(server: string, generation: number, kind: 'create' | 'cancel' = 'create'): Promise<Reserved> {
  const res = await ops(() =>
    db.query<Reserved>(`select verdict, intent_id, claim_version from public.ops_reserve($1, $2, $3, 1, 'ops-a', 120)`, [
      server,
      generation,
      kind,
    ]),
  )
  const reserved = res.rows[0]
  if (!reserved) throw new Error('ops_reserve returned no row')
  return reserved
}

/** How the command ended, written by the holder of its claim. */
async function settle(command: Reserved, outcome: 'accepted' | 'refused' | 'unknown'): Promise<boolean> {
  const res = await ops(() =>
    db.query<{ written: boolean }>(`select public.ops_settle($1, $2, $3, null) as written`, [
      command.intent_id,
      command.claim_version,
      outcome,
    ]),
  )
  return res.rows[0]?.written ?? false
}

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

  it('knows a person’s moves from Rust Ops’ as its machine does (0051)', async () => {
    const held = await db.query<Drawn>(
      `select from_stage, event, to_stage, grows, case when public.ops_is_a_persons(from_stage, event) then 'person' else 'ops' end as whose
         from public.ops_authority_edges()`,
    )
    expect(held.rows.toSorted(byWords)).toEqual(DRAWN.toSorted(byWords))
  })

  it('names fourteen stages, and a server is at one of them, even by its owner’s direct write', async () => {
    expect(STAGES).toHaveLength(14)
    // an adoption by hand is not a move, so the stage's own check answers it, whichever stage it names
    const adoptAt = async (stage: string) =>
      attempt(db, `insert into public.ops_allocations (server_id, org_id, stage) values ($1, $2, $3)`, [await newServer(), orgId, stage])
    for (const stage of STAGES) {
      expect(await adoptAt(stage), stage).toMatchObject({ ok: true })
    }
    for (const stage of ['paused', 'Managed', 'needs_review', '']) {
      expect(await adoptAt(stage), stage).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
  })

  it('takes a server from any stage to any other along its arrows, so a hand that may not skip loses no reach', () => {
    for (const start of STAGES) {
      expect([...pathsFrom(start).keys()].sort(), start).toEqual(STAGES)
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

  it('takes every move the diagram draws, from the stage it starts at, reached through the door', async () => {
    const fromManaged = pathsFrom('managed')
    for (const edge of DIAGRAM) {
      const server = await adopted()
      const path = fromManaged.get(edge.from_stage) ?? []
      await walk(server, path)
      const before = await authorityOf(server)
      expect(before?.stage).toBe(edge.from_stage)
      await reportBehind(db, server, path.length, edge.event, edge.to_stage)
      expect(await move(server, path.length, edge.event, edge.to_stage), `${edge.from_stage} ${edge.event}`).toBe('moved')
      expect(await authorityOf(server)).toEqual({
        stage: edge.to_stage,
        revision: path.length + 1,
        generation: (before?.generation ?? 0) + edge.grows,
      })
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
})

describe('a server sealed and handed to its customer (W-257)', () => {
  it('is sealed only once every command reserved for it has settled, whatever the caller counted', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 2))
    const command = await reserve(server, 2)
    expect(command.verdict).toBe('reserved')
    // the product reports a drain that left nothing unknown; the journal holds a command that may still reach the
    // provider, which no report counts
    await reportBehind(db, server, 2, 'drained', 'sealed')
    expect(await move(server, 2, 'drained', 'sealed')).toBe('unsettled')
    expect(await settle(command, 'unknown')).toBe(true)
    expect(await move(server, 2, 'drained', 'sealed')).toBe('unsettled')
    expect(await authorityOf(server)).toEqual({ stage: 'draining', revision: 2, generation: 2 })
    expect(await movesOf(server)).toHaveLength(2)
    // a lookup found how it ended
    expect(await settle(command, 'refused')).toBe(true)
    expect(await move(server, 2, 'drained', 'sealed')).toBe('moved')
    expect(await authorityOf(server)).toEqual({ stage: 'sealed', revision: 3, generation: 2 })
  })

  it('counts a command of any generation, and only the server’s own', async () => {
    const server = await adopted()
    const beside = await adopted()
    // reserved while the company held the server, under the generation that freezing its intake then retired
    expect((await reserve(server, 1)).verdict).toBe('reserved')
    await walk(server, LONGEST_LOOP.slice(0, 2))
    await walk(beside, LONGEST_LOOP.slice(0, 2))
    await reportBehind(db, server, 2, 'drained', 'sealed')
    await reportBehind(db, beside, 2, 'drained', 'sealed')
    expect(await move(server, 2, 'drained', 'sealed')).toBe('unsettled')
    expect(await move(beside, 2, 'drained', 'sealed')).toBe('moved')
  })

  it('hands a server to its customer only once every command reserved for it has settled, as the seal grows no generation', async () => {
    const server = await adopted()
    await walk(server, [...LONGEST_LOOP.slice(0, 2), ['drained', 'sealed']])
    // 0033 fences a reservation by its generation, and the seal kept it: a command reserved after the seal is taken
    const cancel = await reserve(server, 2, 'cancel')
    expect(cancel.verdict).toBe('reserved')
    expect(await move(server, 3, 'access_revoked', 'customer_setup')).toBe('unsettled')
    expect(await authorityOf(server)).toEqual({ stage: 'sealed', revision: 3, generation: 2 })
    expect(await settle(cancel, 'refused')).toBe(true)
    expect(await move(server, 3, 'access_revoked', 'customer_setup')).toBe('moved')
    // a setup a person looked at resumes under the same count
    expect(await move(server, 4, 'setup_failed', 'needs_review_customer_setup')).toBe('moved')
    const again = await reserve(server, 3, 'cancel')
    expect(again.verdict).toBe('reserved')
    expect(await move(server, 5, 'resume_from_review', 'customer_setup')).toBe('unsettled')
    expect(await settle(again, 'refused')).toBe(true)
    expect(await move(server, 5, 'resume_from_review', 'customer_setup')).toBe('moved')
    expect(await authorityOf(server)).toEqual({ stage: 'customer_setup', revision: 6, generation: 3 })
  })

  it('sends a drain with a command in flight to a person, or back to the company, and holds neither', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 2))
    expect((await reserve(server, 2)).verdict).toBe('reserved')
    await reportBehind(db, server, 2, 'drained', 'needs_review_draining')
    expect(await move(server, 2, 'drained', 'needs_review_draining')).toBe('moved')
    expect(await move(server, 3, 'cancel', 'managed')).toBe('moved')
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 4, generation: 3 })
  })

  it('holds its owner’s hand to the same count, until the hand settles the command on its own row', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 2))
    const command = await reserve(server, 2)
    await reportBehind(db, server, 2, 'drained', 'sealed')
    expect(await byHand(server, `stage = 'sealed', revision = revision + 1`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(
      await attempt(db, `update public.ops_intents set outcome = 'refused', settled_at = now() where id = $1`, [command.intent_id]),
    ).toMatchObject({ ok: true })
    expect(await byHand(server, `stage = 'sealed', revision = revision + 1`)).toMatchObject({ ok: true })
    expect(await authorityOf(server)).toEqual({ stage: 'sealed', revision: 3, generation: 2 })
  })
})

describe('the authority the table holds', () => {
  it('only moves forward, even by its owner’s direct write', async () => {
    const server = await adopted()
    await walk(server, LONGEST_LOOP.slice(0, 1))
    for (const set of ['revision = revision - 1', `stage = 'draining'`, 'generation = generation + 1', 'revision = -1']) {
      expect(await byHand(server, set), set).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
    expect(await authorityOf(server)).toEqual({ stage: 'handover_requested', revision: 1, generation: 1 })
  })

  it('moves only along the diagram, one revision a move, even by its owner’s direct write (W-256)', async () => {
    const server = await adopted()
    for (const set of [
      // a stage the diagram does not draw from managed: Root without a handover, a drain nobody asked for
      `stage = 'customer_setup', revision = revision + 1`,
      `stage = 'draining', generation = generation + 1, revision = revision + 1`,
      // a generation grown where the diagram does not grow it: in place, as 0033's advance grew it, or on an arrow
      // that keeps it
      'generation = generation + 1, revision = revision + 1',
      `stage = 'handover_requested', generation = generation + 1, revision = revision + 1`,
      // a revision taken with nothing moved, and two revisions for one move
      'revision = revision + 1',
      `stage = 'handover_requested', revision = revision + 2`,
    ]) {
      expect(await byHand(server, set), set).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
  })

  it('lets its owner’s hand take an arrow with its growth and the next revision, a last resort the door does not keep', async () => {
    const server = await adopted()
    expect(await byHand(server, `stage = 'handover_requested', revision = revision + 1`)).toMatchObject({ ok: true })
    // intake freezing grows the generation: the arrow taken without its growth is refused as a skip is
    expect(await byHand(server, `stage = 'draining', revision = revision + 1`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    await reportBehind(db, server, 1, 'intake_frozen', 'draining')
    expect(await byHand(server, `stage = 'draining', generation = generation + 1, revision = revision + 1`)).toMatchObject({ ok: true })
    expect(await authorityOf(server)).toEqual({ stage: 'draining', revision: 2, generation: 2 })
    // the door judges its next move from where the hand left the server, and keeps only its own: the missing
    // revisions say a hand moved it
    await reportBehind(db, server, 2, 'drained', 'sealed')
    expect(await move(server, 2, 'drained', 'sealed')).toBe('moved')
    expect((await movesOf(server)).map((m) => m.revision)).toEqual([3])
  })

  it('lets a write that moves nothing through', async () => {
    const server = await adopted()
    expect(await byHand(server, 'stage = stage, generation = generation, revision = revision')).toMatchObject({ ok: true })
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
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
  it('leaves Rust Ops no door that grows a generation outside the diagram (W-256)', async () => {
    const server = await adopted()
    expect(await ops(() => attempt(db, `select public.ops_advance($1, 1)`, [server]))).toMatchObject({
      ok: false,
      code: UNDEFINED_FUNCTION,
    })
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
  })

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
      `select public.ops_authority_held($1, 'sealed')`,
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
      `select public.ops_authority_held($1, 'sealed')`,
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
        `select public.ops_authority_held($1, 'sealed')`,
      ]) {
        expect(await as(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    }
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
  })
})

describe('migration 0040 itself', () => {
  // Run before 0039, every statement of 0040 passes, and 0039 after it brings back `ops_advance` and its own trigger
  // body; the owner applies migrations by hand, so that order is refused out loud instead
  it('refuses to run before 0039, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0038_account_erasure.sql' })
    const refused = await early.exec(readMigration('0040_ops_authority_diagram.sql')).then(
      () => 'ran',
      (error: { code?: string }) => error.code ?? 'no code',
    )
    await early.exec('rollback')
    const advance = await early.query<{ present: boolean }>(
      `select to_regprocedure('public.ops_advance(uuid, bigint)') is not null as present`,
    )
    await early.close()
    expect(refused).toBe(NOT_IN_PREREQUISITE_STATE)
    expect(advance.rows).toEqual([{ present: true }])
  }, 60_000)
})

describe('migration 0041 itself', () => {
  // Run before 0040, 0041's trigger body would be replaced by 0040's, which counts nothing; that order is refused
  it('refuses to run before 0040, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0039_ops_authority.sql' })
    const refused = await early.exec(readMigration('0041_ops_authority_settled.sql')).then(
      () => 'ran',
      (error: { code?: string }) => error.code ?? 'no code',
    )
    await early.exec('rollback')
    const held = await early.query<{ present: boolean }>(
      `select to_regprocedure('public.ops_authority_held(uuid, text)') is not null as present`,
    )
    await early.close()
    expect(refused).toBe(NOT_IN_PREREQUISITE_STATE)
    expect(held.rows).toEqual([{ present: false }])
  }, 60_000)
})

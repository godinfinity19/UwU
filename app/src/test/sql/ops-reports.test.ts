import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { reportBehind } from './ops-report'

/**
 * What the product reports of its own part of a server's handover, and the moves that stand on it (migration 0042,
 * ADR-198, W-257's second half): the product freezes its intake and settles its work in flight, and reports each fact
 * against the revision it read; Rust Ops alone moves the server, and its door moves nothing a report does not stand
 * behind, the export above all. Rust Ops' adapter is held to the same rules by `runtime/ops/tests/authorities`, and a
 * report withdrawn while a seal waits was raced on a real Postgres (`npm run runtime:test:postgres`).
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const CHECK_VIOLATION = '23514'
const FOREIGN_KEY_VIOLATION = '23503'
const NOT_IN_PREREQUISITE_STATE = '55000'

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

/** Rust Ops' door. */
async function move(server: string, seen: number, event: string, to: string): Promise<string> {
  const res = await ops(() => db.query<{ verdict: string }>(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, seen, event, to]))
  const verdict = res.rows[0]?.verdict
  if (!verdict) throw new Error('ops_move returned no verdict')
  return verdict
}

/**
 * The moves given, in order, from revision `from`, each from the revision the one before left, the product reporting
 * what each stands on first.
 */
async function walk(server: string, moves: [string, string][], from = 0): Promise<void> {
  for (const [index, [event, to]] of moves.entries()) {
    const seen = from + index
    await reportBehind(db, server, seen, event, to)
    const verdict = await move(server, seen, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to} at revision ${seen}: ${verdict}`)
  }
}

const TO_REQUESTED: [string, string][] = [['request_handover', 'handover_requested']]
const TO_DRAINING: [string, string][] = [...TO_REQUESTED, ['intake_frozen', 'draining']]

/** The product's door, called as the tables' owner. */
async function report(
  server: string,
  seen: number | null,
  fact: string | null,
  unknown: number | null = null,
  exported: string | null = null,
  org = orgId,
): Promise<string> {
  const res = await db.query<{ verdict: string }>(`select public.ops_report($1, $2, $3, $4, $5, $6) as verdict`, [
    server,
    org,
    seen,
    fact,
    unknown,
    exported,
  ])
  const verdict = res.rows[0]?.verdict
  if (!verdict) throw new Error('ops_report returned no verdict')
  return verdict
}

/** The door's error, when it refuses a fact by name. */
const refusal = (server: string, seen: number, fact: string | null, unknown: number | null = null, exported: string | null = null) =>
  attempt(db, `select public.ops_report($1, $2, $3, $4, $5, $6)`, [server, orgId, seen, fact, unknown, exported])

type Kept = { org_id: string; revision: number; fact: string; unknown_effects: number | null; export: string | null }

const reportsOf = async (server: string): Promise<Kept[]> =>
  (
    await serve(() =>
      db.query<Kept>(
        `select org_id, revision, fact, unknown_effects, export from public.ops_reports where server_id = $1 order by revision`,
        [server],
      ),
    )
  ).rows

const stageOf = async (server: string): Promise<{ stage: string; revision: number } | undefined> =>
  (await db.query<{ stage: string; revision: number }>(`select stage, revision from public.ops_allocations where server_id = $1`, [server]))
    .rows[0]

/** The tables' owner's own hand on a server's allocation, as in the SQL Editor. */
const byHand = (server: string, set: string) => attempt(db, `update public.ops_allocations set ${set} where server_id = $1`, [server])

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'reports@example.com')
  orgId = await orgOf(user)
  otherOrgId = await orgOf(await createUser(db, 'elsewhere@example.com'))
})

afterAll(async () => {
  await db.close()
})

describe('a fact the product reports', () => {
  it('is written only at the revision its writer saw, under the server’s own organization', async () => {
    const server = await adopted()
    await walk(server, TO_REQUESTED)
    for (const seen of [0, 2, null]) {
      expect(await report(server, seen, 'intake_frozen'), `at ${seen}`).toBe('stale')
    }
    expect(await report(server, 1, 'intake_frozen', null, null, otherOrgId)).toBe('unadopted')
    expect(await report(await newServer(), 0, 'intake_frozen')).toBe('unadopted')
    expect(await reportsOf(server)).toEqual([])
    expect(await report(server, 1, 'intake_frozen')).toBe('written')
    expect(await reportsOf(server)).toEqual([{ org_id: orgId, revision: 1, fact: 'intake_frozen', unknown_effects: null, export: null }])
  })

  it('is refused by name where the server’s stage does not await it', async () => {
    const server = await adopted()
    expect(await refusal(server, 0, 'intake_frozen')).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    await walk(server, TO_REQUESTED)
    for (const fact of ['drained', 'sealed', null]) {
      expect(await refusal(server, 1, fact, 0, 'verified'), `${fact}`).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
    await walk(server, [['intake_frozen', 'draining']], 1)
    expect(await refusal(server, 2, 'intake_frozen')).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await reportsOf(server)).toHaveLength(1)
  })

  it('keeps a drain’s count and export, the latest within its revision, and every revision’s', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    expect(await report(server, 2, 'drained', 0, 'missing')).toBe('written')
    expect(await report(server, 2, 'drained', 0, 'verified')).toBe('written')
    expect(await reportsOf(server)).toEqual([
      { org_id: orgId, revision: 1, fact: 'intake_frozen', unknown_effects: null, export: null },
      { org_id: orgId, revision: 2, fact: 'drained', unknown_effects: 0, export: 'verified' },
    ])
  })

  it('carries a drain’s count and export and nothing else, even by its owner’s direct write', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    for (const [unknown, exported] of [
      [null, 'verified'],
      [0, null],
      [-1, 'verified'],
      [0, 'lost'],
    ] as const) {
      expect(await refusal(server, 2, 'drained', unknown, exported), `${unknown} ${exported}`).toMatchObject({
        ok: false,
        code: CHECK_VIOLATION,
      })
    }
    const asked = await adopted()
    await walk(asked, TO_REQUESTED)
    expect(await refusal(asked, 1, 'intake_frozen', 0, null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await refusal(asked, 1, 'intake_frozen', null, 'verified')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    // a member a check compares with nothing is NULL, which a CHECK passes (CL-113)
    expect(
      await attempt(
        db,
        `insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export)
         values ($1, $2, 2, 'drained', null, null)`,
        [server, orgId],
      ),
    ).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })

  it('belongs to a server in the journal, under its own organization', async () => {
    const insert = (server: string, org: string) =>
      attempt(db, `insert into public.ops_reports (server_id, org_id, revision, fact) values ($1, $2, 1, 'intake_frozen')`, [
        server,
        org,
      ])
    expect(await insert(await newServer(), orgId)).toMatchObject({ ok: false, code: FOREIGN_KEY_VIOLATION })
    expect(await insert(await adopted(), otherOrgId)).toMatchObject({ ok: false, code: FOREIGN_KEY_VIOLATION })
  })
})

describe('a move that stands on the product’s report', () => {
  it('freezes a server only once the product reports its intake frozen', async () => {
    const server = await adopted()
    await walk(server, TO_REQUESTED)
    expect(await move(server, 1, 'intake_frozen', 'draining')).toBe('unreported')
    expect(await stageOf(server)).toEqual({ stage: 'handover_requested', revision: 1 })
    expect(await report(server, 1, 'intake_frozen')).toBe('written')
    expect(await move(server, 1, 'intake_frozen', 'draining')).toBe('moved')
  })

  it('seals a server only on a drain reported with nothing unknown and its export verified or waived, whatever its caller says', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    expect(await move(server, 2, 'drained', 'sealed')).toBe('unreported')
    for (const [unknown, exported] of [
      [0, 'missing'],
      [2, 'verified'],
      [1, 'waived'],
    ] as const) {
      expect(await report(server, 2, 'drained', unknown, exported)).toBe('written')
      expect(await move(server, 2, 'drained', 'sealed'), `${unknown} ${exported}`).toBe('unreported')
    }
    expect(await stageOf(server)).toEqual({ stage: 'draining', revision: 2 })
    expect(await report(server, 2, 'drained', 0, 'waived')).toBe('written')
    expect(await move(server, 2, 'drained', 'sealed')).toBe('moved')
    expect(await stageOf(server)).toEqual({ stage: 'sealed', revision: 3 })
  })

  it('sends a drain to a person only on a report that left an effect unknown', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    expect(await move(server, 2, 'drained', 'needs_review_draining')).toBe('unreported')
    expect(await report(server, 2, 'drained', 0, 'verified')).toBe('written')
    expect(await move(server, 2, 'drained', 'needs_review_draining')).toBe('unreported')
    expect(await report(server, 2, 'drained', 3, 'missing')).toBe('written')
    expect(await move(server, 2, 'drained', 'needs_review_draining')).toBe('moved')
    // a person settled what stayed unknown: the server drains again, and the product reports again
    await reportBehind(db, server, 3, 'resume_from_review', 'draining')
    expect(await move(server, 3, 'resume_from_review', 'draining')).toBe('moved')
    expect(await move(server, 4, 'drained', 'sealed')).toBe('unreported')
  })

  it('stands on the report at the revision it moves from, never one of an earlier handover', async () => {
    const server = await adopted()
    await walk(server, [...TO_DRAINING, ['cancel', 'managed'], ['request_handover', 'handover_requested']])
    expect(await move(server, 4, 'intake_frozen', 'draining')).toBe('unreported')
  })

  it('answers unreported before it counts the commands in flight', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    const reserved = await ops(() => db.query(`select verdict from public.ops_reserve($1, 2, 'create', 1, 'ops-a', 120)`, [server]))
    expect(reserved.rows).toEqual([{ verdict: 'reserved' }])
    expect(await move(server, 2, 'drained', 'sealed')).toBe('unreported')
    expect(await report(server, 2, 'drained', 0, 'verified')).toBe('written')
    expect(await move(server, 2, 'drained', 'sealed')).toBe('unsettled')
  })

  it('holds its owner’s hand to the same report, until the hand reports first', async () => {
    const server = await adopted()
    await walk(server, TO_REQUESTED)
    expect(await byHand(server, `stage = 'draining', generation = generation + 1, revision = revision + 1`)).toMatchObject({
      ok: false,
      code: CHECK_VIOLATION,
    })
    expect(await report(server, 1, 'intake_frozen')).toBe('written')
    expect(await byHand(server, `stage = 'draining', generation = generation + 1, revision = revision + 1`)).toMatchObject({ ok: true })
    expect(await byHand(server, `stage = 'sealed', revision = revision + 1`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await report(server, 2, 'drained', 0, 'verified')).toBe('written')
    expect(await byHand(server, `stage = 'sealed', revision = revision + 1`)).toMatchObject({ ok: true })
    expect(await stageOf(server)).toEqual({ stage: 'sealed', revision: 3 })
  })
})

describe('who reaches the reports', () => {
  it('lets Rust Ops read every report, and write none, not even through the door', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    const read = await ops(() => db.query(`select revision, fact from public.ops_reports where server_id = $1`, [server]))
    expect(read.rows).toEqual([{ revision: 1, fact: 'intake_frozen' }])
    for (const sql of [
      `select public.ops_report(server_id, org_id, 2, 'drained', 0, 'verified') from public.ops_allocations where server_id = $1`,
      `insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export)
       select server_id, org_id, 2, 'drained', 0, 'verified' from public.ops_allocations where server_id = $1`,
      `update public.ops_reports set fact = 'drained' where server_id = $1`,
      `delete from public.ops_reports where server_id = $1`,
      `select public.ops_authority_unreported($1, 2, 'draining', 'sealed')`,
    ]) {
      expect(await ops(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('lets the server read a report, and write one only through its door (0044)', async () => {
    const server = await adopted()
    await walk(server, TO_DRAINING)
    expect(await reportsOf(server)).toHaveLength(1)
    const said = await serve(() =>
      db.query<{ verdict: string }>(`select public.ops_report($1, $2, 2, 'drained', 0, 'verified') as verdict`, [server, orgId]),
    )
    expect(said.rows).toEqual([{ verdict: 'written' }])
    for (const sql of [
      `insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export)
       select server_id, org_id, 2, 'drained', 0, 'verified' from public.ops_allocations where server_id = $1`,
      `update public.ops_reports set fact = 'drained' where server_id = $1`,
      `delete from public.ops_reports where server_id = $1`,
      `select public.ops_authority_unreported($1, 2, 'draining', 'sealed')`,
    ]) {
      expect(await serve(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('lets no page or visitor read a report or call the door', async () => {
    const server = await adopted()
    for (const as of [<T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      for (const sql of [
        `select * from public.ops_reports where server_id = $1`,
        `select public.ops_report($1, '${orgId}', 0, 'intake_frozen', null, null)`,
        `select public.ops_authority_unreported($1, 0, 'handover_requested', 'draining')`,
      ]) {
        expect(await as(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    }
  })
})

describe('migration 0042 itself', () => {
  // Run before 0041, 0042's bodies of the door and the trigger would be put back by 0041's, which read no report
  it('refuses to run before 0041, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0040_ops_authority_diagram.sql' })
    const refused = await early.exec(readMigration('0042_ops_reports.sql')).then(
      () => 'ran',
      (error: { code?: string }) => error.code ?? 'no code',
    )
    await early.exec('rollback')
    const table = await early.query<{ present: boolean }>(`select to_regclass('public.ops_reports') is not null as present`)
    await early.close()
    expect(refused).toBe(NOT_IN_PREREQUISITE_STATE)
    expect(table.rows).toEqual([{ present: false }])
  }, 60_000)
})

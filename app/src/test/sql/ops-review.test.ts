import { randomUUID } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { reportBehind } from './ops-report'

/**
 * A person's word that ends a drain's review (migration 0045, ADR-201, W-265): a server drained with an effect nobody
 * knows waits for a person, who looks at the platform, lets go of the posts looked at and says so in one call; Rust Ops
 * then drains the server again, and moves it on nothing else. Rust Ops' adapter is held to the same rules by
 * `runtime/ops/tests/authorities`.
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const CHECK_VIOLATION = '23514'
const NOT_IN_PREREQUISITE_STATE = '55000'

let db: PGlite
let user: TestUser
let orgId: string
let otherOrgId: string
const admin = randomUUID()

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

/** A server in the journal, managed, at revision 0 and generation 1. */
async function adopted(): Promise<string> {
  const res = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = res.rows[0]?.id
  if (!server) throw new Error('managed_servers insert returned no id')
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  return server
}

/** Rust Ops' door. */
async function move(server: string, seen: number, event: string, to: string): Promise<string | undefined> {
  const res = await ops(() => db.query<{ verdict: string }>(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, seen, event, to]))
  return res.rows[0]?.verdict
}

async function walk(server: string, moves: readonly (readonly [string, string])[], from = 0): Promise<void> {
  for (const [index, [event, to]] of moves.entries()) {
    await reportBehind(db, server, from + index, event, to)
    const verdict = await move(server, from + index, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to} at revision ${from + index}: ${verdict}`)
  }
}

/** A start on a managed server whose answer never came: its ticket. */
async function unknownStart(server: string, kind: 'run' | 'publication' = 'publication'): Promise<string> {
  const ticket = randomUUID()
  await serve(() => db.query(`select public.ops_start_open($1, $2, $3, $4)`, [ticket, server, orgId, kind]))
  await serve(() => db.query(`select public.ops_start_close($1, $2, 'unknown')`, [ticket, orgId]))
  return ticket
}

const TO_DRAINING = [
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
] as const

/** A server whose drain left `kinds` unknown, waiting for a person at revision 3: the tickets, in their order. */
async function waiting(...kinds: ('run' | 'publication')[]): Promise<{ server: string; tickets: string[] }> {
  const server = await adopted()
  const tickets: string[] = []
  for (const kind of kinds) tickets.push(await unknownStart(server, kind))
  await walk(server, TO_DRAINING)
  await serve(() => db.query(`select public.ops_report($1, $2, 2, 'drained', $3, 'missing')`, [server, orgId, Math.max(kinds.length, 1)]))
  expect(await move(server, 2, 'drained', 'needs_review_draining')).toBe('moved')
  return { server, tickets }
}

type Said = { seen?: number | null; by?: string | null; starts?: string[] | null; org?: string }

const REVIEW = `select public.ops_review($1, $2, $3, $4, $5::uuid[]) as verdict`
const said = (server: string, { seen = 3, by = admin, starts = [], org = orgId }: Said): unknown[] => [server, org, seen, by, starts]

/** The door of the person's word, as the product's server calls it. */
async function review(server: string, word: Said = {}): Promise<string | undefined> {
  const res = await serve(() => db.query<{ verdict: string }>(REVIEW, said(server, word)))
  return res.rows[0]?.verdict
}

const refusal = (server: string, word: Said = {}) => serve(() => attempt(db, REVIEW, said(server, word)))

const startsOf = async (server: string): Promise<string[]> =>
  (await db.query<{ id: string }>(`select id from public.ops_starts where server_id = $1 order by opened_at`, [server])).rows.map((row) => row.id)

const reviewsOf = async (server: string): Promise<unknown[]> =>
  (
    await db.query(
      `select org_id, revision, fact, unknown_effects, export, reviewed_by from public.ops_reports where server_id = $1 and fact = 'reviewed' order by revision`,
      [server],
    )
  ).rows

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'review@example.com')
  orgId = await orgOf(user)
  otherOrgId = await orgOf(await createUser(db, 'elsewhere@example.com'))
})

afterAll(async () => {
  await db.close()
})

describe('a person’s word that a drain was looked at', () => {
  it('lets go of the posts looked at and keeps who said so, in one call', async () => {
    const { server, tickets } = await waiting('publication', 'publication')
    expect(await review(server, { starts: tickets })).toBe('written')
    expect(await startsOf(server)).toEqual([])
    expect(await reviewsOf(server)).toEqual([
      { org_id: orgId, revision: 3, fact: 'reviewed', unknown_effects: null, export: null, reviewed_by: admin },
    ])
  })

  it('leaves a post it does not name, and a run, which only the engine can tell the end of', async () => {
    const { server, tickets } = await waiting('publication', 'publication', 'run')
    expect(await review(server, { starts: [tickets[0] ?? '', tickets[2] ?? ''] })).toBe('written')
    expect(await startsOf(server)).toEqual([tickets[1], tickets[2]])
  })

  it('never lets go of another server’s post', async () => {
    const theirs = await waiting('publication')
    const { server } = await waiting('publication')
    expect(await review(server, { starts: theirs.tickets })).toBe('written')
    expect(await startsOf(theirs.server)).toEqual(theirs.tickets)
  })

  it('said twice is one word, the first person’s', async () => {
    const { server, tickets } = await waiting('publication')
    expect(await review(server, { starts: tickets })).toBe('written')
    expect(await review(server, { starts: tickets, by: randomUUID() })).toBe('written')
    expect(await reviewsOf(server)).toMatchObject([{ reviewed_by: admin }])
  })

  it('is stale once the server moved since it was read, and lets go of nothing', async () => {
    const { server, tickets } = await waiting('publication')
    expect(await review(server, { seen: 2, starts: tickets })).toBe('stale')
    expect(await review(server, { seen: null, starts: tickets })).toBe('stale')
    expect(await startsOf(server)).toEqual(tickets)
    expect(await reviewsOf(server)).toEqual([])
  })

  it('is unadopted under another organization, and lets go of nothing', async () => {
    const { server, tickets } = await waiting('publication')
    expect(await review(server, { org: otherOrgId, starts: tickets })).toBe('unadopted')
    expect(await startsOf(server)).toEqual(tickets)
  })

  it('is refused by name where no drain waits for a person', async () => {
    const server = await adopted()
    const ticket = await unknownStart(server)
    for (const [seen, move] of [[0, TO_DRAINING[0]], [1, TO_DRAINING[1]], [2, null]] as const) {
      expect(await refusal(server, { seen, starts: [ticket] }), String(seen)).toMatchObject({ ok: false, code: INVALID_PARAMETER })
      if (move) await walk(server, [move], seen)
    }
    expect(await startsOf(server)).toEqual([ticket])
  })

  it('names the person and a list of posts it can hold', async () => {
    const { server, tickets } = await waiting('publication')
    for (const word of [{ by: null }, { starts: null }, { starts: Array.from({ length: 501 }, () => randomUUID()) }]) {
      expect(await refusal(server, word)).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
    expect(await startsOf(server)).toEqual(tickets)
  })

  it('carries its person and nothing of a drain, and no other fact names one, even by the tables’ owner', async () => {
    const { server } = await waiting('publication')
    const row = (fact: string, unknown: number | null, exported: string | null, by: string | null) =>
      attempt(
        db,
        `insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export, reviewed_by) values ($1, $2, 90, $3, $4, $5, $6)`,
        [server, orgId, fact, unknown, exported, by],
      )
    for (const [fact, unknown, exported, by] of [
      ['reviewed', null, null, null],
      ['reviewed', 0, null, admin],
      ['reviewed', null, 'missing', admin],
      ['drained', 0, 'missing', admin],
      ['intake_frozen', null, null, admin],
      ['looked_at', null, null, admin],
    ] as const) {
      expect(await row(fact, unknown, exported, by), `${fact} ${unknown} ${exported}`).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
    expect(await row('reviewed', null, null, admin)).toMatchObject({ ok: true })
  })
})

describe('a drain that goes on after its review', () => {
  it('does so only on the person’s word at the revision it waits at', async () => {
    const { server, tickets } = await waiting('publication')
    expect(await move(server, 3, 'resume_from_review', 'draining')).toBe('unreported')
    expect(await review(server, { starts: tickets })).toBe('written')
    expect(await move(server, 3, 'resume_from_review', 'draining')).toBe('moved')
    // sent to a person again, it waits for a word of its own
    await walk(server, [['drained', 'needs_review_draining']], 4)
    expect(await move(server, 5, 'resume_from_review', 'draining')).toBe('unreported')
  })

  it('is called off without one, since the company takes its server back', async () => {
    const { server } = await waiting('publication')
    expect(await move(server, 3, 'cancel', 'managed')).toBe('moved')
  })

  it('counts again what the word left', async () => {
    const { server, tickets } = await waiting('publication', 'publication')
    await review(server, { starts: tickets.slice(0, 1) })
    await move(server, 3, 'resume_from_review', 'draining')
    const count = (unknown: number) =>
      serve(() => attempt(db, `select public.ops_report($1, $2, 4, 'drained', $3, 'missing')`, [server, orgId, unknown]))
    expect(await count(0)).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await count(1)).toMatchObject({ ok: true })
  })

  it('holds the tables’ owner’s hand to the same word', async () => {
    const { server } = await waiting('publication')
    const byHand = () => attempt(db, `update public.ops_allocations set stage = 'draining', revision = revision + 1 where server_id = $1`, [server])
    expect(await byHand()).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    await review(server)
    expect(await byHand()).toMatchObject({ ok: true })
  })

  it('leaves the other reviews as they were: none stands on the product’s word', async () => {
    const { server, tickets } = await waiting('publication')
    await review(server, { starts: tickets })
    await walk(
      server,
      [
        ['resume_from_review', 'draining'],
        ['drained', 'sealed'],
        ['access_revoked', 'customer_setup'],
        ['setup_failed', 'needs_review_customer_setup'],
      ],
      3,
    )
    expect(await refusal(server, { seen: 7 })).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await move(server, 7, 'resume_from_review', 'customer_setup')).toBe('moved')
  })
})

describe('who may say it', () => {
  it('is the product’s server alone, through the door', async () => {
    const { server } = await waiting('publication')
    for (const as of [ops, <T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      expect(await as(() => attempt(db, REVIEW, said(server, {})))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
    const direct = `insert into public.ops_reports (server_id, org_id, revision, fact, reviewed_by) values ($1, '${orgId}', 3, 'reviewed', gen_random_uuid())`
    expect(await serve(() => attempt(db, direct, [server]))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    expect(await review(server)).toBe('written')
  })
})

describe('migration 0045 itself', () => {
  it('refuses to run before 0043, whose starts it lets go of, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0042_ops_reports.sql' })
    const refused = await early.exec(readMigration('0045_ops_review.sql')).then(
      () => 'ran',
      (error: { code?: string }) => error.code ?? 'no code',
    )
    await early.exec('rollback')
    const door = await early.query<{ present: boolean }>(
      `select to_regprocedure('public.ops_review(uuid, uuid, bigint, uuid, uuid[])') is not null as present`,
    )
    await early.close()
    expect(refused).toBe(NOT_IN_PREREQUISITE_STATE)
    expect(door.rows).toEqual([{ present: false }])
  }, 60_000)
})

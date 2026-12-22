import { randomUUID } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { reportBehind } from './ops-report'

/**
 * The starts of work on a server's engine, each under a short lease (migration 0043, ADR-199, W-220 (٣)): a start is
 * allowed only while the company holds the server, and the product's report that its intake is frozen waits for every
 * start allowed before the handover began. What the answer owes to the allocation's lock, twenty starts against a
 * handover and a handover against a start, was raced on a real Postgres (`npm run runtime:test:postgres`, race S).
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const CHECK_VIOLATION = '23514'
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

/** The moves given, in order, from revision `from`, the product reporting first what each stands on. */
async function walk(server: string, moves: readonly (readonly [string, string])[], from = 0): Promise<void> {
  for (const [index, [event, to]] of moves.entries()) {
    const seen = from + index
    await reportBehind(db, server, seen, event, to)
    const res = await ops(() => db.query<{ verdict: string }>(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, seen, event, to]))
    const verdict = res.rows[0]?.verdict
    if (verdict !== 'moved') throw new Error(`${event} to ${to} at revision ${seen}: ${verdict}`)
  }
}

const REQUEST = ['request_handover', 'handover_requested'] as const
const FREEZE = ['intake_frozen', 'draining'] as const

/** The product's door before a start, as its server calls it, under a ticket the server made. */
async function open(server: string, { ticket = randomUUID(), kind = 'run' }: { ticket?: string; kind?: string } = {}): Promise<string> {
  const res = await serve(() =>
    db.query<{ verdict: string }>(`select public.ops_start_open($1, $2, $3, $4) as verdict`, [ticket, server, orgId, kind]),
  )
  const verdict = res.rows[0]?.verdict
  if (!verdict) throw new Error('ops_start_open returned no verdict')
  return verdict
}

/** A start allowed on a managed server: its ticket. */
async function started(server: string, kind = 'run'): Promise<string> {
  const ticket = randomUUID()
  const verdict = await open(server, { ticket, kind })
  if (verdict !== 'open') throw new Error(`a start on ${server}: ${verdict}`)
  return ticket
}

type Lease = { id: string; org_id: string; generation: number; kind: string; unknown: boolean; seconds: number }

const leasesOf = async (server: string): Promise<Lease[]> =>
  (
    await serve(() =>
      db.query<Lease>(
        `select id, org_id, generation, kind, unknown_at is not null as unknown,
                extract(epoch from expires_at - opened_at)::int as seconds
           from public.ops_starts where server_id = $1 order by opened_at`,
        [server],
      ),
    )
  ).rows

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'starts@example.com')
  orgId = await orgOf(user)
  otherOrgId = await orgOf(await createUser(db, 'elsewhere@example.com'))
})

afterAll(async () => {
  await db.close()
})

describe('a start of work on a server', () => {
  it('is allowed while the company holds the server, under a lease of fifteen minutes', async () => {
    const server = await adopted()
    const ticket = randomUUID()
    expect(await open(server, { ticket })).toBe('open')
    expect(await leasesOf(server)).toEqual([{ id: ticket, org_id: orgId, generation: 1, kind: 'run', unknown: false, seconds: 900 }])
  })

  it('is held from the moment a handover is asked for, and keeps no lease', async () => {
    const server = await adopted()
    await walk(server, [REQUEST])
    expect(await open(server)).toBe('held')
    await walk(server, [FREEZE], 1)
    expect(await open(server)).toBe('held')
    expect(await leasesOf(server)).toEqual([])
  })

  it('is allowed again once the handover is cancelled, under the new generation', async () => {
    const server = await adopted()
    await walk(server, [REQUEST, ['cancel', 'managed']])
    await started(server)
    expect(await leasesOf(server)).toMatchObject([{ generation: 2 }])
  })

  it('is no business of the journal on a server it does not hold', async () => {
    const server = await newServer()
    expect(await open(server)).toBe('unadopted')
  })

  it('is refused by name for a server of another organization, and for no server at all', async () => {
    const server = await adopted()
    const wrong = `select public.ops_start_open('${randomUUID()}', $1, $2, 'run')`
    expect(await serve(() => attempt(db, wrong, [server, otherOrgId]))).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await serve(() => attempt(db, wrong, [server, null]))).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await serve(() => attempt(db, wrong, [null, orgId]))).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await leasesOf(server)).toEqual([])
  })

  it('names what it starts: a run, a publication or a change to the engine, and nothing else', async () => {
    const server = await adopted()
    for (const kind of ['run', 'publication', 'change']) await started(server, kind)
    const wrong = `select public.ops_start_open($1, $2, $3, 'health')`
    expect(await serve(() => attempt(db, wrong, [randomUUID(), server, orgId]))).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await leasesOf(server)).toHaveLength(3)
  })

  it('asked again under its ticket, its first answer lost, is the same start, a handover begun in between or not', async () => {
    const server = await adopted()
    const ticket = randomUUID()
    expect(await open(server, { ticket })).toBe('open')
    expect(await open(server, { ticket })).toBe('open')
    expect(await leasesOf(server)).toHaveLength(1)
    await walk(server, [REQUEST])
    expect(await open(server, { ticket })).toBe('open')
    expect(await open(server)).toBe('held')
    expect(await leasesOf(server)).toMatchObject([{ id: ticket }])
  })

  it('asked again past its time, or once nobody could say what came of it, is held: the freeze no longer waits for it', async () => {
    const server = await adopted()
    const [late, lost] = [await started(server), await started(server)]
    await db.query(`update public.ops_starts set expires_at = clock_timestamp() where id = $1`, [late])
    await serve(() => db.query(`select public.ops_start_close($1, $2, 'unknown')`, [lost, orgId]))
    for (const ticket of [late, lost]) expect(await open(server, { ticket })).toBe('held')
    await walk(server, [REQUEST])
    for (const ticket of [late, lost]) expect(await open(server, { ticket })).toBe('held')
  })

  it('is refused by name under the ticket of another server’s start', async () => {
    const [server, other] = [await adopted(), await adopted()]
    const ticket = await started(other)
    expect(await serve(() => attempt(db, `select public.ops_start_open($1, $2, $3, 'run')`, [ticket, server, orgId]))).toMatchObject({
      ok: false,
      code: INVALID_PARAMETER,
    })
    expect(await leasesOf(server)).toEqual([])
  })
})

describe('a start the product settles', () => {
  /** The product's door after a start, as its server calls it. */
  async function close(ticket: string, outcome: string, org = orgId): Promise<string | undefined> {
    const res = await serve(() => db.query<{ verdict: string }>(`select public.ops_start_close($1, $2, $3) as verdict`, [ticket, org, outcome]))
    return res.rows[0]?.verdict
  }

  it('lets its lease go once the engine’s answer is known, and only once', async () => {
    const server = await adopted()
    const ticket = await started(server)
    const other = await started(server)
    expect(await close(ticket, 'settled')).toBe('closed')
    expect(await leasesOf(server)).toMatchObject([{ id: other }])
    expect(await close(ticket, 'settled')).toBe('missing')
  })

  it('stays, marked unknown, when nobody can say whether the engine took it, until somebody finds out', async () => {
    const server = await adopted()
    const ticket = await started(server)
    expect(await close(ticket, 'unknown')).toBe('closed')
    expect(await leasesOf(server)).toMatchObject([{ id: ticket, unknown: true }])
    const [first] = await marks(ticket)
    expect(await close(ticket, 'unknown')).toBe('closed')
    expect(await marks(ticket)).toEqual([first])
    expect(await close(ticket, 'settled')).toBe('closed')
    expect(await leasesOf(server)).toEqual([])
  })

  it('settles after its server is asked back too', async () => {
    const server = await adopted()
    const ticket = await started(server)
    await walk(server, [REQUEST])
    expect(await close(ticket, 'settled')).toBe('closed')
    expect(await leasesOf(server)).toEqual([])
  })

  it('is out of another organization’s reach', async () => {
    const server = await adopted()
    const ticket = await started(server)
    expect(await close(ticket, 'settled', otherOrgId)).toBe('missing')
    expect(await close(ticket, 'unknown', otherOrgId)).toBe('missing')
    expect(await leasesOf(server)).toMatchObject([{ id: ticket, unknown: false }])
  })

  it('takes no word but settled or unknown', async () => {
    const server = await adopted()
    const ticket = await started(server)
    for (const outcome of ['started', '', null]) {
      expect(await serve(() => attempt(db, `select public.ops_start_close($1, $2, $3)`, [ticket, orgId, outcome]))).toMatchObject({
        ok: false,
        code: INVALID_PARAMETER,
      })
    }
    expect(await leasesOf(server)).toMatchObject([{ id: ticket, unknown: false }])
  })

  /** When a start was marked unknown, as the text the database keeps. */
  const marks = async (ticket: string): Promise<{ at: string }[]> =>
    (await serve(() => db.query<{ at: string }>(`select unknown_at::text as at from public.ops_starts where id = $1`, [ticket]))).rows
})

describe('the product’s report that its intake is frozen', () => {
  /** The product's door for its reports, as its server calls it. */
  async function frozen(server: string, seen = 1): Promise<string | undefined> {
    const res = await serve(() =>
      db.query<{ verdict: string }>(`select public.ops_report($1, $2, $3, 'intake_frozen', null, null) as verdict`, [server, orgId, seen]),
    )
    return res.rows[0]?.verdict
  }

  const close = (ticket: string, outcome: 'settled' | 'unknown') =>
    serve(() => db.query(`select public.ops_start_close($1, $2, $3)`, [ticket, orgId, outcome]))

  const reports = async (server: string): Promise<number> =>
    (await serve(() => db.query(`select 1 from public.ops_reports where server_id = $1`, [server]))).rows.length

  const freeze = async (server: string): Promise<string | undefined> => {
    const res = await ops(() =>
      db.query<{ verdict: string }>(`select public.ops_move($1, 1, 'intake_frozen', 'draining') as verdict`, [server]),
    )
    return res.rows[0]?.verdict
  }

  it('waits for every start allowed before the handover began, and the server with it', async () => {
    const server = await adopted()
    const [first, second] = [await started(server), await started(server, 'publication')]
    await walk(server, [REQUEST])
    expect(await frozen(server)).toBe('starting')
    await close(first, 'settled')
    expect(await frozen(server)).toBe('starting')
    expect(await reports(server)).toBe(0)
    expect(await freeze(server)).toBe('unreported')
    await close(second, 'settled')
    expect(await frozen(server)).toBe('written')
    expect(await freeze(server)).toBe('moved')
  })

  it('does not wait for a start nobody can say anything of: that one is the drain’s to count', async () => {
    const server = await adopted()
    const ticket = await started(server)
    await walk(server, [REQUEST])
    await close(ticket, 'unknown')
    expect(await frozen(server)).toBe('written')
    expect(await leasesOf(server)).toMatchObject([{ id: ticket, unknown: true }])
  })

  it('does not wait past its time for a start its door never came back to', async () => {
    const server = await adopted()
    const ticket = await started(server)
    await walk(server, [REQUEST])
    await db.query(`update public.ops_starts set expires_at = now() + interval '1 minute' where id = $1`, [ticket])
    expect(await frozen(server)).toBe('starting')
    await db.query(`update public.ops_starts set expires_at = now() - interval '1 second' where id = $1`, [ticket])
    expect(await frozen(server)).toBe('written')
    expect(await leasesOf(server)).toMatchObject([{ id: ticket, unknown: false }])
  })

  it('does not wait for another server’s starts', async () => {
    const [server, other] = [await adopted(), await adopted()]
    await started(other)
    await walk(server, [REQUEST])
    expect(await frozen(server)).toBe('written')
  })

  it('still answers for the revision it names, and refuses a fact the stage does not await, before it looks at a start', async () => {
    const server = await adopted()
    await started(server)
    expect(await attempt(db, `select public.ops_report($1, $2, 0, 'intake_frozen', null, null)`, [server, orgId])).toMatchObject({
      ok: false,
      code: INVALID_PARAMETER,
    })
    await walk(server, [REQUEST])
    expect(await frozen(server, 0)).toBe('stale')
  })
})

describe('the product’s report that a server is drained', () => {
  /** A drain reported with its count, as the product's server says it. */
  const drained = (server: string, unknown: number | null) =>
    serve(() => attempt(db, `select public.ops_report($1, $2, 2, 'drained', $3, 'verified')`, [server, orgId, unknown]))

  const settle = (ticket: string) => serve(() => db.query(`select public.ops_start_close($1, $2, 'settled')`, [ticket, orgId]))

  const counted = async (server: string): Promise<(number | null)[]> =>
    (
      await serve(() =>
        db.query<{ unknown_effects: number | null }>(`select unknown_effects from public.ops_reports where server_id = $1 and fact = 'drained'`, [
          server,
        ]),
      )
    ).rows.map((row) => row.unknown_effects)

  /** A server draining, with a start nobody can say anything of and one whose lease ended without a word. */
  async function draining(): Promise<{ server: string; marked: string; silent: string }> {
    const server = await adopted()
    const [marked, silent] = [await started(server), await started(server, 'publication')]
    await serve(() => db.query(`select public.ops_start_close($1, $2, 'unknown')`, [marked, orgId]))
    await db.query(`update public.ops_starts set expires_at = now() - interval '1 second' where id = $1`, [silent])
    await walk(server, [REQUEST, FREEZE])
    return { server, marked, silent }
  }

  it('is refused under the starts the journal itself has not settled, and writes nothing (W-259)', async () => {
    const { server } = await draining()
    for (const unknown of [0, 1]) {
      expect(await drained(server, unknown), `${unknown}`).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
    expect(await counted(server)).toEqual([])
    // the product may know of more than the journal does: a publication its platform never answered
    expect(await drained(server, 3)).toMatchObject({ ok: true })
    expect(await counted(server)).toEqual([3])
  })

  it('may count none once each start is settled', async () => {
    const { server, marked, silent } = await draining()
    await settle(marked)
    expect(await drained(server, 0)).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    await settle(silent)
    expect(await drained(server, 0)).toMatchObject({ ok: true })
    expect(await counted(server)).toEqual([0])
  })

  it('does not count another server’s starts', async () => {
    const { server, marked, silent } = await draining()
    await draining()
    await settle(marked)
    await settle(silent)
    expect(await drained(server, 0)).toMatchObject({ ok: true })
  })

  it('is timed from the moment the drain began, and from the start again once a person sent it back (ADR-200)', async () => {
    const { server } = await draining()
    /** How long the server has been draining, as the product's server reads it. */
    const drainingFor = async (): Promise<number | undefined> =>
      (
        await serve(() =>
          db.query<{ seconds: number }>(
            `select extract(epoch from now() - moved_at)::int as seconds from public.ops_allocations where server_id = $1 and stage = 'draining'`,
            [server],
          ),
        )
      ).rows[0]?.seconds
    const longAgo = () =>
      db.exec(`set session_replication_role = replica;
        update public.ops_allocations set moved_at = now() - interval '7 hours' where server_id = '${server}';
        set session_replication_role = origin`)
    expect(await drainingFor()).toBe(0)
    await longAgo()
    expect(await drainingFor()).toBe(7 * 3600)

    await drained(server, 2)
    await ops(() => db.query(`select public.ops_move($1, 2, 'drained', 'needs_review_draining')`, [server]))
    expect(await drainingFor()).toBeUndefined()
    await longAgo()
    await ops(() => db.query(`select public.ops_move($1, 3, 'resume_from_review', 'draining')`, [server]))
    expect(await drainingFor()).toBe(0)
  })

  it('with no count at all is still refused by the report’s own shape', async () => {
    const { server, marked, silent } = await draining()
    expect(await drained(server, null)).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    await settle(marked)
    await settle(silent)
    expect(await drained(server, null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })
})

describe('who reaches the starts', () => {
  it('lets the server read them, and write one only through the doors', async () => {
    const server = await adopted()
    await started(server)
    expect(await leasesOf(server)).toHaveLength(1)
    for (const sql of [
      `insert into public.ops_starts (server_id, org_id, generation, kind) values ($1, '${orgId}', 1, 'run')`,
      `update public.ops_starts set unknown_at = now() where server_id = $1`,
      `delete from public.ops_starts where server_id = $1`,
    ]) {
      expect(await serve(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('lets neither Rust Ops, a page nor a visitor read them or call a door', async () => {
    const server = await adopted()
    await started(server)
    for (const as of [ops, <T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      for (const sql of [
        `select * from public.ops_starts where server_id = $1`,
        `select public.ops_start_open(gen_random_uuid(), $1, '${orgId}', 'run')`,
        `select public.ops_start_close($1, '${orgId}', 'settled')`,
      ]) {
        expect(await as(() => attempt(db, sql, [server])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    }
  })
})

describe('migration 0044 itself', () => {
  // Run before 0043, 0044's body of the report would be put back by 0043's, which takes the product's count as it comes
  it('refuses to run before 0043, and opens the door to nobody then', async () => {
    const early = await freshDatabase({ through: '0042_ops_reports.sql' })
    const refused = await early.exec(readMigration('0044_ops_product_reports.sql')).then(
      () => 'ran',
      (error: { code?: string }) => error.code ?? 'no code',
    )
    await early.exec('rollback')
    const door = await early.query<{ open: boolean }>(
      `select has_function_privilege('service_role', 'public.ops_report(uuid, uuid, bigint, text, integer, text)', 'execute') as open`,
    )
    await early.close()
    expect(refused).toBe(NOT_IN_PREREQUISITE_STATE)
    expect(door.rows).toEqual([{ open: false }])
  }, 60_000)
})

describe('migration 0043 itself', () => {
  // Run before 0042, 0043's body of the report would be put back by 0042's, which waits for no start
  it('refuses to run before 0042, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0041_ops_authority_settled.sql' })
    const refused = await early.exec(readMigration('0043_ops_starts.sql')).then(
      () => 'ran',
      (error: { code?: string }) => error.code ?? 'no code',
    )
    await early.exec('rollback')
    const table = await early.query<{ present: boolean }>(`select to_regclass('public.ops_starts') is not null as present`)
    await early.close()
    expect(refused).toBe(NOT_IN_PREREQUISITE_STATE)
    expect(table.rows).toEqual([{ present: false }])
  }, 60_000)
})

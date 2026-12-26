import { randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, undoOf, type TestUser } from './harness'
import { moveServer } from './ops-move'
import { issueRelease } from './ops-release'
import { reportBehind } from './ops-report'
import { retire } from './ops-retire'

/**
 * When a managed server's host last asked, and the two things its silence hides (migration 0060): a host that stopped
 * asking, and a release that was begun and never ended. Each is named to the minute that tells a person of it
 * (`lib/ops/missing-agents.ts`), once.
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const NOT_IN_PREREQUISITE_STATE = '55000'
const MIGRATION = '0060_ops_silent_hosts.sql'
const BEFORE = '0059_one_live_install.sql'

let db: PGlite
let user: TestUser
let orgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)
const newKey = (): string => randomBytes(32).toString('hex')

async function newServer(on = db, org = orgId): Promise<string> {
  const made = await on.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [org])
  const server = made.rows[0]?.id ?? ''
  await on.query(`select public.ops_adopt($1)`, [server])
  return server
}

/** A host of the server, let in under its generation now. Answers its key. */
async function letIn(server: string, on = db): Promise<string> {
  const key = newKey()
  const { rows } = await on.query<{ verdict: string }>(
    `select e.verdict from public.ops_allocations a, lateral public.ops_agent_open(a.server_id, a.generation, 60) o,
       lateral public.ops_agent_enroll(a.server_id, o.token, $2) e where a.server_id = $1`,
    [server, key],
  )
  if (rows[0]?.verdict !== 'enrolled') throw new Error(`a host of ${server}: ${rows[0]?.verdict}`)
  return key
}

/** The two asks a host that is in makes: where it stands, and the newest release waiting for it. */
const ASKS = ['ops_agent_standing', 'ops_release_newest'] as const
const ask = async (door: (typeof ASKS)[number], key: string): Promise<unknown[]> => (await serve(() => db.query(`select * from public.${door}($1)`, [key]))).rows

/** When the server's hosts last asked, in seconds from now (behind it), the first let in first; null for one that never did. */
async function askedAgo(server: string, on = db): Promise<(number | null)[]> {
  const { rows } = await on.query<{ ago: number | null }>(
    `select extract(epoch from clock_timestamp() - asked_at)::float8 as ago from public.ops_agents where server_id = $1 order by opened_at`,
    [server],
  )
  return rows.map((row) => row.ago)
}
/** As if the server's host had last asked, and before that been let in, so long ago. */
const lastAsked = (server: string, ago: string) =>
  db.query(
    `update public.ops_agents set asked_at = clock_timestamp() - $2::interval, enrolled_at = least(enrolled_at, clock_timestamp() - $2::interval)
      where server_id = $1 and ended_at is null and enrolled_at is not null`,
    [server, ago],
  )

type Silent = { server_id: string; org_id: string; silent_since: Date }
const silent = async (hours: number | null = 6): Promise<Silent[]> => (await serve(() => db.query<Silent>(`select * from public.ops_agents_silent($1)`, [hours]))).rows

type Unended = { server_id: string; org_id: string; sequence: number; kept_at: Date }
const unended = async (hours: number | null = 24): Promise<Unended[]> =>
  (await serve(() => db.query<Unended>(`select * from public.ops_releases_unended($1)`, [hours]))).rows

/** A release of the server's present generation, kept so long ago. Answers its number. */
async function keptAgo(server: string, ago: string): Promise<number> {
  const sequence = await issueRelease(db, server)
  await db.query(`update public.ops_releases set kept_at = clock_timestamp() - $3::interval where server_id = $1 and sequence = $2`, [server, sequence, ago])
  return sequence
}

/** Rust Ops' order for the server, or its cancel, and what the provider said to it. */
async function told(server: string, kind: 'create' | 'cancel', outcome: 'accepted' | 'refused'): Promise<void> {
  const { rows } = await db.query<{ intent_id: number }>(`select * from public.ops_reserve($1, 1, $2, 1, 'ops-a', 120)`, [server, kind])
  await db.query(`select public.ops_settle($1, 1, $2, $3)`, [rows[0]?.intent_id, outcome, kind === 'create' ? 'order-1' : null])
}

/** Rust Ops' door, from revision 0, each move with the report it stands on. */
async function walk(server: string, moves: readonly (readonly [string, string])[]): Promise<void> {
  for (const [revision, [event, to]] of moves.entries()) {
    await reportBehind(db, server, revision, event, to)
    const verdict = await moveServer(db, server, revision, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
  }
}

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'silence@example.test')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
}, 60_000)

afterAll(async () => db.close())

describe('when a host last asked', () => {
  it.each(ASKS)('is kept as it asks through %s, whose answer is what it was', async (door) => {
    const server = await newServer()
    const key = await letIn(server)
    expect(await askedAgo(server)).toEqual([null])

    const answer = await ask(door, key)

    expect(answer).toMatchObject([{ generation: 1 }])
    expect((await askedAgo(server))[0]).toBeLessThan(5)
    await lastAsked(server, '1 hour')
    expect(await ask(door, key)).toEqual(answer)
    expect((await askedAgo(server))[0]).toBeLessThan(5)
  })

  it('is written once in ten minutes at most, however often it asks', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await lastAsked(server, '9 minutes')
    for (const door of ASKS) await ask(door, key)
    expect((await askedAgo(server))[0]).toBeGreaterThan(8 * 60)

    await lastAsked(server, '10 minutes')
    await ask('ops_release_newest', key)
    expect((await askedAgo(server))[0]).toBeLessThan(5)
  })

  it('is the host’s that asks and no other’s, and nobody’s for a key that is not in', async () => {
    const server = await newServer()
    const before = await letIn(server)
    const other = await newServer()
    await letIn(other)
    const now = await letIn(server)
    for (const door of ASKS) {
      expect(await ask(door, before)).toEqual([])
      expect(await ask(door, newKey())).toEqual([])
    }
    expect([await askedAgo(server), await askedAgo(other)]).toEqual([[null, null], [null]])
    await ask('ops_agent_standing', now)
    expect(await askedAgo(server)).toEqual([null, expect.any(Number)])
    expect(await askedAgo(other)).toEqual([null])
  })

  // PostgREST runs a function it remembers as one that only reads in such a transaction, until it has read the schema again
  it.each(ASKS)('costs a host its answer in no transaction that may not write: %s', async (door) => {
    const server = await newServer()
    const key = await letIn(server)
    await db.exec('begin transaction read only')
    try {
      expect(await ask(door, key)).toMatchObject([{ generation: 1 }])
    } finally {
      await db.exec('rollback')
    }
    expect(await askedAgo(server)).toEqual([null])
  })
})

describe('a host that stopped asking', () => {
  // what the cases before left silent is said first
  beforeEach(async () => void (await silent(1)))

  it('is named once, with since when, and only after as many hours as it is asked for', async () => {
    const server = await newServer()
    await letIn(server)
    await lastAsked(server, '5 hours 59 minutes')
    expect(await silent(6)).toEqual([])
    await lastAsked(server, '6 hours')
    const [named] = await silent(6)
    expect(named).toMatchObject({ server_id: server, org_id: orgId })
    expect(Date.now() - Number(named?.silent_since)).toBeGreaterThan(5.9 * 3_600_000)
    expect(await silent(6)).toEqual([])
  })

  it('is named again once it had come back and stopped again', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await lastAsked(server, '7 hours')
    expect(await silent()).toMatchObject([{ server_id: server }])
    await ask('ops_agent_standing', key)
    expect(await silent()).toEqual([])
    // as if the hours since had passed: it was told of, came back after that, and then asked no more
    await db.query(`update public.ops_agents set told_at = told_at - interval '9 hours', asked_at = asked_at - interval '8 hours' where server_id = $1`, [server])
    expect(await silent()).toMatchObject([{ server_id: server }])
    expect(await silent()).toEqual([])
  })

  it('is named from the moment it was let in when it never asked anything', async () => {
    const server = await newServer()
    await letIn(server)
    expect(await silent()).toEqual([])
    await db.query(`update public.ops_agents set enrolled_at = clock_timestamp() - interval '6 hours' where server_id = $1`, [server])
    const [named] = await silent()
    expect(named).toMatchObject({ server_id: server, silent_since: expect.any(Date) })
    expect(await silent()).toEqual([])
  })

  it('is no host whose place ended, no token nobody brought, and no server its provider was told to end', async () => {
    const ended = await newServer()
    await letIn(ended)
    await lastAsked(ended, '7 hours')
    await db.query(`select public.ops_agent_end($1)`, [ended])
    const waiting = await newServer()
    await db.query(`select public.ops_agent_open($1, 1, 60)`, [waiting])
    await db.query(`update public.ops_agents set opened_at = now() - interval '9 hours', expires_at = now() - interval '8 hours' where server_id = $1`, [waiting])
    const leaving = await newServer()
    await letIn(leaving)
    await lastAsked(leaving, '7 hours')
    await told(leaving, 'cancel', 'accepted')
    expect(await silent()).toEqual([])
  })

  it('is one whose server was ordered from its provider, and one whose provider would not end it', async () => {
    const ordered = await newServer()
    const staying = await newServer()
    await told(ordered, 'create', 'accepted')
    await told(staying, 'cancel', 'refused')
    for (const [server, ago] of [
      [ordered, '8 hours'],
      [staying, '7 hours'],
    ] as const) {
      await letIn(server)
      await lastAsked(server, ago)
    }
    expect(await silent()).toMatchObject([{ server_id: ordered }, { server_id: staying }])
  })

  it('is named on the way to its customer too, as long as the company holds it', async () => {
    const server = await newServer()
    await letIn(server)
    await walk(server, [
      ['request_handover', 'handover_requested'],
      ['intake_frozen', 'draining'],
      ['drained', 'sealed'],
    ])
    await lastAsked(server, '7 hours')
    expect(await silent()).toMatchObject([{ server_id: server }])
  })

  it('is one of a hundred at a time, the longest silent first, and the rest are named at the next asking', async () => {
    const servers = await db.query<{ id: string }>(
      `insert into public.managed_servers (org_id, provider) select $1, 'contabo' from generate_series(1, 101) returning id`,
      [orgId],
    )
    const ids = servers.rows.map((row) => row.id)
    await db.query(`insert into public.ops_allocations (server_id, org_id) select unnest($1::uuid[]), $2`, [ids, orgId])
    await db.query(
      `insert into public.ops_agents (server_id, org_id, generation, token_hash, opened_at, expires_at, public_key, enrolled_at, asked_at)
       select id, $2, 1, encode(sha256(uuid_send(id)), 'hex'), now() - interval '40 hours', now() - interval '30 hours',
              encode(sha256(uuid_send(id) || 'key'), 'hex'), now() - interval '39 hours', now() - interval '6 hours' - n * interval '1 minute'
         from unnest($1::uuid[]) with ordinality as each (id, n)`,
      [ids, orgId],
    )
    const first = await silent()
    expect(first.map((named) => named.server_id)).toEqual(ids.slice(1).reverse())
    expect(await silent()).toMatchObject([{ server_id: ids[0] }])
  })
})

describe('a release that was begun and has not ended', () => {
  beforeEach(async () => void (await unended(1)))

  it('is named once, by its number and since when, and only after as many hours as it is asked for', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await keptAgo(server, '23 hours 59 minutes')
    // a host that has begun one asks where it stands until that has ended
    await ask('ops_agent_standing', key)
    expect(await unended(24)).toEqual([])
    await db.query(`update public.ops_releases set kept_at = kept_at - interval '1 minute' where server_id = $1`, [server])
    const [named] = await unended(24)
    expect(named).toMatchObject({ server_id: server, org_id: orgId, sequence })
    expect(Date.now() - Number(named?.kept_at)).toBeGreaterThan(23.9 * 3_600_000)
    expect(await unended(24)).toEqual([])
  })

  it('is none that ended, in whatever word', async () => {
    for (const [ended, refusal] of [
      ['healthy', null],
      ['rolled_back', null],
      ['stuck', null],
      ['refused', 'expired'],
      ['customer_busy', null],
    ]) {
      const server = await newServer()
      const key = await letIn(server)
      await keptAgo(server, '25 hours')
      await db.query(`update public.ops_releases set ended = $2, refusal = $3, reported_at = clock_timestamp() where server_id = $1`, [server, ended, refusal])
      await ask('ops_release_newest', key)
    }
    expect(await unended()).toEqual([])
  })

  it('is the newest alone: one that another took the place of is asked of no host any more', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await keptAgo(server, '30 hours')
    const newer = await keptAgo(server, '2 hours')
    // given, and nothing signed under it: it takes no place
    await db.query(`select public.ops_release_reserve($1, 1)`, [server])
    await ask('ops_release_newest', key)
    expect(await unended()).toEqual([])
    await db.query(`update public.ops_releases set kept_at = clock_timestamp() - interval '25 hours' where server_id = $1 and sequence = $2`, [server, newer])
    expect(await unended()).toMatchObject([{ server_id: server, sequence: newer }])
  })

  it('is none its host may never have been offered: it has asked nothing since, or the release is of a generation that passed', async () => {
    const quiet = await newServer()
    await letIn(quiet)
    await keptAgo(quiet, '25 hours')
    expect(await unended()).toEqual([])
    await lastAsked(quiet, '26 hours')
    expect(await unended()).toEqual([])
    const moved = await newServer()
    const key = await letIn(moved)
    await keptAgo(moved, '25 hours')
    await retire(db, moved)
    await ask('ops_release_newest', key)
    expect(await unended()).toEqual([])
  })

  it('is none on a server on its way to its customer, and none of a host whose place ended', async () => {
    const leaving = await newServer()
    const key = await letIn(leaving)
    await keptAgo(leaving, '25 hours')
    await ask('ops_agent_standing', key)
    await moveServer(db, leaving, 0, 'request_handover', 'handover_requested')
    const gone = await newServer()
    const last = await letIn(gone)
    await keptAgo(gone, '25 hours')
    await ask('ops_agent_standing', last)
    await db.query(`select public.ops_agent_end($1)`, [gone])
    expect(await unended()).toEqual([])
  })

  it('is one of a hundred at a time, the oldest first, and the rest are named at the next asking', async () => {
    const servers: string[] = []
    for (let n = 1; n <= 101; n += 1) {
      const server = await newServer()
      const key = await letIn(server)
      await keptAgo(server, `${1500 + n} minutes`)
      await ask('ops_agent_standing', key)
      servers.push(server)
    }
    const first = await unended()
    expect(first.map((named) => named.server_id)).toEqual(servers.slice(1).reverse())
    expect(await unended()).toMatchObject([{ server_id: servers[0] }])
    // a hundred older ones that ended take no place among them
    await db.query(
      `update public.ops_releases set told_at = null, ended = case when server_id <> $2 then 'healthy' end,
              reported_at = case when server_id <> $2 then clock_timestamp() end
        where server_id = any ($1::uuid[])`,
      [servers, servers[0]],
    )
    expect(await unended()).toMatchObject([{ server_id: servers[0] }])
  }, 60_000)
})

describe('who may ask', () => {
  it('lets the product’s server hear both, for an hour at the least, and nobody note a question by hand', async () => {
    const ops = async <T>(fn: () => Promise<T>): Promise<T> => {
      await db.exec('set role uwu_ops')
      try {
        return await fn()
      } finally {
        await db.exec('reset role')
      }
    }
    const calls = [
      [`select * from public.ops_agents_silent(6)`, ['server']],
      [`select * from public.ops_releases_unended(24)`, ['server']],
      [`select public.ops_agent_asked('${newKey()}')`, []],
    ] as const
    for (const [sql, allowed] of calls) {
      const asked = {
        ops: await ops(() => attempt(db, sql)),
        server: await serve(() => attempt(db, sql)),
        person: await asUser(db, user, () => attempt(db, sql)),
        visitor: await asAnon(db, () => attempt(db, sql)),
      }
      const refused = Object.entries(asked).filter(([, res]) => !res.ok && res.code === PERMISSION_DENIED)
      expect({ sql, refused: refused.map(([name]) => name) }).toEqual({
        sql,
        refused: ['ops', 'server', 'person', 'visitor'].filter((name) => !(allowed as readonly string[]).includes(name)),
      })
    }
    for (const door of ['ops_agents_silent', 'ops_releases_unended']) {
      for (const hours of [null, 0, -1]) {
        expect({ door, hours, res: await serve(() => attempt(db, `select * from public.${door}($1)`, [hours])) }).toMatchObject({
          res: { ok: false, code: INVALID_PARAMETER },
        })
      }
    }
  })
})

describe('the migration', () => {
  /** A database from before it, with a server whose first host gave way to a second three days ago. */
  async function older(): Promise<{ old: PGlite; server: string; key: string }> {
    const old = await freshDatabase({ through: BEFORE })
    const owner = await createUser(old, 'before@example.test')
    const { rows } = await old.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
    const server = await newServer(old, rows[0]?.org_id ?? '')
    await letIn(server, old)
    const key = await letIn(server, old)
    await old.query(`update public.ops_agents set enrolled_at = enrolled_at - interval '3 days'`)
    return { old, server, key }
  }

  it('counts a host that was in before it from the moment it runs, and keeps what it knows when it runs again', async () => {
    const { old, server, key } = await older()
    const waiting = await newServer(old, (await old.query<{ org_id: string }>(`select org_id from public.ops_agents limit 1`)).rows[0]?.org_id)
    await old.query(`select public.ops_agent_open($1, 1, 60)`, [waiting])
    await old.exec(readMigration(MIGRATION))
    // the host before it ended, and what it asked was never kept; nor has a token nobody brought asked anything
    const [first, last] = await askedAgo(server, old)
    expect([first, await askedAgo(waiting, old)]).toEqual([null, [null]])
    expect(last).toBeLessThan(5)
    expect((await old.query(`select * from public.ops_agents_silent(1)`)).rows).toEqual([])
    expect((await old.query(`select * from public.ops_agent_standing($1)`, [key])).rows).toEqual([{ server_id: server, generation: 1 }])

    await old.query(`update public.ops_agents set asked_at = asked_at - interval '1 hour'`)
    await old.exec(readMigration(MIGRATION))
    expect((await askedAgo(server, old))[1]).toBeGreaterThan(3590)
    await old.close()
  }, 60_000)

  it('is undone with every host and every release still there, and each host still answered', async () => {
    const { old, server, key } = await older()
    const sequence = await issueRelease(old, server)
    const kept = async (): Promise<unknown[]> =>
      (await old.query(`select g.public_key, g.enrolled_at, g.ended_at, r.sequence, r.kept_at, r.ended from public.ops_agents g cross join public.ops_releases r order by 1`)).rows
    const before = await kept()
    await old.exec(readMigration(MIGRATION))
    await old.exec(undoOf(MIGRATION))
    expect(await kept()).toEqual(before)
    expect(before).toHaveLength(2)
    expect((await old.query(`select generation, split_part(manifest, E'\\n', 5) as says from public.ops_release_newest($1)`, [key])).rows).toEqual([
      { generation: 1, says: `sequence ${sequence}` },
    ])
    await old.close()
  }, 60_000)

  it('refuses to run before the journal keeps how a release ended', async () => {
    const early = await freshDatabase({ through: '0053_ops_releases.sql' })
    await expect(early.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: NOT_IN_PREREQUISITE_STATE })
    await early.close()
  }, 60_000)
})

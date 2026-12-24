import { createHash, randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { reportBehind } from './ops-report'

/**
 * Which host may speak as a managed server's agent (migration 0047, ADR-206): the product's server opens an admission
 * and gets a token once, to send with the order of the server; the host answers with a key it made itself, and both end
 * when the server leaves the company's hands. The callers are `lib/ops/first-boot.ts` and `lib/ops/agent-door.ts`.
 */

const CHECK_VIOLATION = '23514'
const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const NOT_IN_PREREQUISITE_STATE = '55000'

let db: PGlite
let user: TestUser
let orgId: string

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)
const sha256 = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex')
/** A host's public key: 32 bytes as the door writes them down. */
const newKey = (): string => randomBytes(32).toString('hex')

/** Rust Ops' own role (0033, W-223). */
async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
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

type Opened = { verdict: string; token: string | null }
async function open(server: string, generation = 1, minutes = 60): Promise<Opened> {
  const res = await serve(() => db.query<Opened>(`select * from public.ops_agent_open($1, $2, $3)`, [server, generation, minutes]))
  return res.rows[0] ?? { verdict: 'no row', token: null }
}
async function tokenFor(server: string, generation = 1): Promise<string> {
  const { verdict, token } = await open(server, generation)
  if (token === null) throw new Error(`no token: ${verdict}`)
  return token
}

type Enrolled = { verdict: string; generation: number | null }
async function enroll(server: string, token: string, key: string): Promise<Enrolled> {
  const res = await serve(() => db.query<Enrolled>(`select * from public.ops_agent_enroll($1, $2, $3)`, [server, token, key]))
  return res.rows[0] ?? { verdict: 'no row', generation: null }
}
/** What the server answers a host's key: the server it speaks for and that server's generation, or nothing. */
async function standing(key: string): Promise<{ server_id: string; generation: number }[]> {
  return (await serve(() => db.query<{ server_id: string; generation: number }>(`select * from public.ops_agent_standing($1)`, [key]))).rows
}
/** An enrolled host's key. */
async function hosted(server: string, generation = 1): Promise<string> {
  const key = newKey()
  expect(await enroll(server, await tokenFor(server, generation), key)).toEqual({ verdict: 'enrolled', generation })
  return key
}

const expire = (server: string) =>
  db.query(`update public.ops_agents set opened_at = now() - interval '2 hours', expires_at = now() - interval '1 second' where server_id = $1`, [server])

/** Rust Ops' command for the server, and what became of it at the provider. */
async function commanded(server: string, kind: 'create' | 'cancel', outcome: 'accepted' | 'refused' | 'unknown'): Promise<void> {
  const settled = await ops(async () => {
    const { rows } = await db.query<{ intent_id: number | null }>(`select * from public.ops_reserve($1, 1, $2, 1, 'ops-a', 120)`, [server, kind])
    return db.query<{ ok: boolean }>(`select public.ops_settle($1, 1, $2, $3) as ok`, [rows[0]?.intent_id, outcome, outcome === 'accepted' ? 'ref-1' : null])
  })
  expect(settled.rows).toEqual([{ ok: true }])
}

type Unclaimed = { server_id: string; org_id: string; generation: number }
/** The servers the minute hears of, whose token ran out with no host. */
async function unclaimed(): Promise<Unclaimed[]> {
  return (await serve(() => db.query<Unclaimed>(`select * from public.ops_agents_unclaimed()`))).rows
}
const waiting = async (server: string): Promise<number> =>
  (await db.query(`select id from public.ops_agents where server_id = $1 and ended_at is null`, [server])).rows.length

/** Rust Ops' door, from revision `from`, each move with the report it stands on. */
async function walk(server: string, moves: readonly (readonly [string, string])[], from = 0): Promise<void> {
  for (const [index, [event, to]] of moves.entries()) {
    await reportBehind(db, server, from + index, event, to)
    const res = await ops(() => db.query<{ verdict: string }>(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, from + index, event, to]))
    const verdict = res.rows[0]?.verdict
    if (verdict !== 'moved') throw new Error(`${event} to ${to} at revision ${from + index}: ${verdict}`)
  }
}

const TO_SEALED = [
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
  ['drained', 'sealed'],
] as const
const TO_CUSTOMER = [...TO_SEALED, ['access_revoked', 'customer_setup']] as const
const TO_REBUILDING = [
  ...TO_CUSTOMER,
  ['customer_host_verified', 'self_managed'],
  ['approve_restore', 'restore_approved'],
  ['reinstall_submitted', 'rebuilding'],
] as const
/** Two moves grow the generation on the way to a rebuilt server: the freeze and the revoked access. */
const REBUILT_GENERATION = 3

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'agents@example.test')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
}, 60_000)

afterAll(async () => db.close())

describe('a server’s admission is opened once, for a short while', () => {
  it('gives the server a token of 256 bits and keeps only its digest', async () => {
    const server = await adopted()
    const { verdict, token } = await open(server)
    expect({ verdict, token }).toEqual({ verdict: 'opened', token: expect.stringMatching(/^[0-9a-f]{64}$/) })
    const kept = await serve(() => db.query(`select * from public.ops_agents where server_id = $1`, [server]))
    expect(kept.rows).toMatchObject([{ token_hash: sha256(token ?? ''), generation: 1, public_key: null, enrolled_at: null, ended_at: null }])
    expect(JSON.stringify(kept.rows)).not.toContain(token)
  })

  it('ends the token before it when another is opened, so one alone is good', async () => {
    const server = await adopted()
    const first = await tokenFor(server)
    const second = await tokenFor(server)
    expect(await enroll(server, first, newKey())).toEqual({ verdict: 'ended', generation: null })
    expect(await enroll(server, second, newKey())).toEqual({ verdict: 'enrolled', generation: 1 })
  })

  it('opens nothing for a generation that moved, a server outside the journal, or one in its customer’s hands', async () => {
    const server = await adopted()
    expect(await open(server, 2)).toEqual({ verdict: 'stale', token: null })
    expect(await open('00000000-0000-4000-8000-000000000000')).toEqual({ verdict: 'unadopted', token: null })
    await walk(server, TO_CUSTOMER)
    expect(await open(server, REBUILT_GENERATION)).toEqual({ verdict: 'held', token: null })
    expect((await serve(() => db.query(`select id from public.ops_agents where server_id = $1`, [server]))).rows).toEqual([])
  })

  it('opens nothing on a server being handed over', async () => {
    const server = await adopted()
    await walk(server, TO_SEALED)
    expect(await open(server, 2)).toEqual({ verdict: 'held', token: null })
  })

  it('takes a life of a minute to a day, and no other', async () => {
    const server = await adopted()
    for (const minutes of [0, -1, 1441, null]) {
      const res = await serve(() => attempt(db, `select * from public.ops_agent_open($1, 1, $2)`, [server, minutes]))
      expect({ minutes, res }).toMatchObject({ minutes, res: { ok: false, code: INVALID_PARAMETER } })
    }
    expect((await open(server, 1, 1440)).verdict).toBe('opened')
    const longer = await attempt(db, `update public.ops_agents set expires_at = opened_at + interval '25 hours' where server_id = $1`, [server])
    expect(longer).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })
})

describe('a host is let in with the key it made, once', () => {
  it('stands for its server under the generation the server is at', async () => {
    const server = await adopted()
    const key = await hosted(server)
    expect(await standing(key)).toEqual([{ server_id: server, generation: 1 }])
    expect(await standing(newKey())).toEqual([])
  })

  it('answers the same host again when its first answer was lost, after the token’s time too', async () => {
    const server = await adopted()
    const token = await tokenFor(server)
    const key = newKey()
    expect(await enroll(server, token, key)).toEqual({ verdict: 'enrolled', generation: 1 })
    await expire(server)
    expect(await enroll(server, token, key)).toEqual({ verdict: 'enrolled', generation: 1 })
    expect((await serve(() => db.query(`select id from public.ops_agents where server_id = $1`, [server]))).rows).toHaveLength(1)
  })

  it('says a spent token is spent to any other key, and keeps the first host in', async () => {
    const server = await adopted()
    const token = await tokenFor(server)
    const key = newKey()
    await enroll(server, token, key)
    expect(await enroll(server, token, newKey())).toEqual({ verdict: 'spent', generation: null })
    expect(await standing(key)).toHaveLength(1)
  })

  it('refuses a token nobody opened, another server’s token, and one past its time', async () => {
    const server = await adopted()
    const other = await adopted()
    const token = await tokenFor(server)
    expect(await enroll(server, randomBytes(32).toString('hex'), newKey())).toEqual({ verdict: 'unknown', generation: null })
    expect(await enroll(other, token, newKey())).toEqual({ verdict: 'unknown', generation: null })
    expect(await enroll('00000000-0000-4000-8000-000000000000', token, newKey())).toEqual({ verdict: 'unknown', generation: null })
    await expire(server)
    expect(await enroll(server, token, newKey())).toEqual({ verdict: 'expired', generation: null })
  })

  it('does not take the digest the journal keeps for the token', async () => {
    const server = await adopted()
    const token = await tokenFor(server)
    expect(await enroll(server, sha256(token), newKey())).toEqual({ verdict: 'unknown', generation: null })
  })

  it('takes a token and a key of 32 bytes in lowercase hex, and nothing else', async () => {
    const server = await adopted()
    const token = await tokenFor(server)
    for (const [t, k] of [
      ['', newKey()],
      [token.toUpperCase(), newKey()],
      [token, 'ab'],
      [token, null],
      [null, newKey()],
    ]) {
      const res = await serve(() => attempt(db, `select * from public.ops_agent_enroll($1, $2, $3)`, [server, t, k]))
      expect({ t, k, res }).toMatchObject({ res: { ok: false, code: INVALID_PARAMETER } })
    }
  })

  it('lets one key speak for one server, once: a key seen before opens nothing anywhere', async () => {
    const server = await adopted()
    const other = await adopted()
    const key = await hosted(server)
    expect(await enroll(other, await tokenFor(other), key)).toEqual({ verdict: 'reused', generation: null })
    await tokenFor(server)
    expect(await enroll(server, await tokenFor(server), key)).toEqual({ verdict: 'reused', generation: null })
    expect(await standing(key)).toEqual([{ server_id: server, generation: 1 }])
  })

  it('puts a new host in the place of the one before it, whose key is refused from then on', async () => {
    const server = await adopted()
    const before = await hosted(server)
    const token = await tokenFor(server)
    // a token alone takes nobody's place
    expect(await standing(before)).toHaveLength(1)
    const after = newKey()
    expect(await enroll(server, token, after)).toEqual({ verdict: 'enrolled', generation: 1 })
    expect(await standing(before)).toEqual([])
    expect(await standing(after)).toHaveLength(1)
  })
})

describe('a host’s place ends with the company’s', () => {
  it('ends the host’s key and any open token as the server goes to its customer', async () => {
    const server = await adopted()
    const key = await hosted(server)
    await walk(server, TO_SEALED)
    // still ours: the drain and the seal are the company's work on its own server
    expect(await standing(key)).toEqual([{ server_id: server, generation: 2 }])
    await walk(server, [['access_revoked', 'customer_setup']], TO_SEALED.length)
    expect(await standing(key)).toEqual([])
    const left = await serve(() => db.query(`select id from public.ops_agents where server_id = $1 and ended_at is null`, [server]))
    expect(left.rows).toEqual([])
  })

  it('never lets the old key back in once the server is managed again, though its customer held a copy', async () => {
    const server = await adopted()
    const old = newKey()
    const used = await tokenFor(server)
    await enroll(server, used, old)
    const token = await tokenFor(server)
    await walk(server, [...TO_REBUILDING, ['reinstall_verified', 'verifying'], ['restored', 'ready_paused'], ['resume', 'managed']])
    expect(await standing(old)).toEqual([])
    expect(await enroll(server, token, newKey())).toEqual({ verdict: 'ended', generation: null })
    expect(await enroll(server, token, old)).toEqual({ verdict: 'ended', generation: null })
    // the token that let it in, brought by the very key it let in: the answer a lost one is given while the host is in
    expect(await enroll(server, used, old)).toEqual({ verdict: 'ended', generation: null })
  })

  it('ends them when the move was by hand, not through Rust Ops’ door', async () => {
    const server = await adopted()
    const key = await hosted(server)
    await walk(server, TO_SEALED)
    await db.query(`update public.ops_allocations set stage = 'customer_setup', generation = generation + 1, revision = revision + 1 where server_id = $1`, [server])
    expect(await standing(key)).toEqual([])
  })

  it('leaves another server’s host alone', async () => {
    const server = await adopted()
    const other = await adopted()
    const key = await hosted(other)
    await walk(server, TO_CUSTOMER)
    expect(await standing(key)).toEqual([{ server_id: other, generation: 1 }])
  })

  it('keeps the host through a handover its owner cancelled, under the new generation', async () => {
    const server = await adopted()
    const key = await hosted(server)
    await walk(server, [...TO_SEALED, ['cancel', 'managed']])
    expect(await standing(key)).toEqual([{ server_id: server, generation: 3 }])
  })

  it('has a host that comes in during a handover wait, and lets it in once the owner cancelled', async () => {
    const server = await adopted()
    const token = await tokenFor(server)
    const key = newKey()
    await walk(server, TO_SEALED)
    expect(await enroll(server, token, key)).toEqual({ verdict: 'later', generation: null })
    await walk(server, [['cancel', 'managed']], TO_SEALED.length)
    expect(await enroll(server, token, key)).toEqual({ verdict: 'enrolled', generation: 3 })
  })

  it('lets a rebuilt server’s next host in after its owner resumed, under the generation the resume began', async () => {
    const server = await adopted()
    await walk(server, [...TO_REBUILDING, ['reinstall_verified', 'verifying'], ['restored', 'ready_paused']])
    const token = await tokenFor(server, REBUILT_GENERATION)
    await walk(server, [['resume', 'managed']], TO_REBUILDING.length + 2)
    expect(await enroll(server, token, newKey())).toEqual({ verdict: 'enrolled', generation: REBUILT_GENERATION + 1 })
  })

  it('has a rebuilt host wait until its fresh boot is verified, and keeps its token', async () => {
    const server = await adopted()
    await walk(server, TO_REBUILDING)
    const token = await tokenFor(server, REBUILT_GENERATION)
    const key = newKey()
    expect(await enroll(server, token, key)).toEqual({ verdict: 'later', generation: null })
    await walk(server, [['reinstall_verified', 'verifying']], TO_REBUILDING.length)
    expect(await enroll(server, token, key)).toEqual({ verdict: 'enrolled', generation: REBUILT_GENERATION })
  })

  it('opens the token of a rebuild before the reinstall that carries it is sent', async () => {
    const server = await adopted()
    await walk(server, TO_REBUILDING.slice(0, -1))
    expect((await open(server, REBUILT_GENERATION)).verdict).toBe('opened')
  })

  it('is ended by Rust Ops at once, host and open token both, and once', async () => {
    const server = await adopted()
    const key = await hosted(server)
    const token = await tokenFor(server)
    const end = async () => (await ops(() => db.query<{ n: number }>(`select public.ops_agent_end($1) as n`, [server]))).rows[0]?.n
    expect(await end()).toBe(2)
    expect(await standing(key)).toEqual([])
    expect(await enroll(server, token, newKey())).toEqual({ verdict: 'ended', generation: null })
    expect(await end()).toBe(0)
  })
})

describe('a server whose host never came in is said once', () => {
  // what the cases before left waiting is said first
  beforeEach(unclaimed)

  it('names the server once its token has run out, and ends the token', async () => {
    const server = await adopted()
    await commanded(server, 'create', 'accepted')
    const token = await tokenFor(server)
    expect(await unclaimed()).toEqual([])
    await expire(server)
    expect(await unclaimed()).toEqual([{ server_id: server, org_id: orgId, generation: 1 }])
    expect(await unclaimed()).toEqual([])
    expect(await enroll(server, token, newKey())).toEqual({ verdict: 'ended', generation: null })
  })

  it('names a server that has no order of ours in the journal, since it was there before', async () => {
    const server = await adopted()
    await tokenFor(server)
    await expire(server)
    expect(await unclaimed()).toMatchObject([{ server_id: server }])
  })

  it('leaves a host that came in where it is, however old its token', async () => {
    const server = await adopted()
    const key = await hosted(server)
    await expire(server)
    expect(await unclaimed()).toEqual([])
    expect(await standing(key)).toEqual([{ server_id: server, generation: 1 }])
  })

  it('names no server the provider never had, may not have, or no longer has, and ends its token all the same', async () => {
    const refused = await adopted()
    await commanded(refused, 'create', 'refused')
    const lost = await adopted()
    await commanded(lost, 'create', 'unknown')
    const cancelled = await adopted()
    await commanded(cancelled, 'create', 'accepted')
    await commanded(cancelled, 'cancel', 'accepted')
    for (const server of [refused, lost, cancelled]) {
      await tokenFor(server)
      await expire(server)
    }
    expect(await unclaimed()).toEqual([])
    expect(await Promise.all([refused, lost, cancelled].map(waiting))).toEqual([0, 0, 0])
  })

  it('waits while a server may still pass to its customer, and names it once the owner cancelled', async () => {
    const server = await adopted()
    await tokenFor(server)
    await walk(server, TO_SEALED)
    await expire(server)
    expect(await unclaimed()).toEqual([])
    await walk(server, [['cancel', 'managed']], TO_SEALED.length)
    expect(await unclaimed()).toMatchObject([{ server_id: server }])
    expect(await unclaimed()).toEqual([])
  })

  it('names a server only at the stages whose host is the company’s, or is being made', async () => {
    const { rows } = await db.query<{ id: string; stage: string }>(
      `with stages as (select distinct unnest(array[from_stage, to_stage]) as stage from public.ops_authority_edges()),
            servers as (insert into public.managed_servers (org_id, provider) select $1, 'contabo' from stages returning id),
            placed as (select id, stage from (select id, row_number() over () as n from servers) s join (select stage, row_number() over () as n from stages) t using (n)),
            adopted as (insert into public.ops_allocations (server_id, org_id, stage) select id, $1, stage from placed),
            tokens as (insert into public.ops_agents (server_id, org_id, generation, token_hash, opened_at, expires_at)
                       select id, $1, 1, encode(sha256(uuid_send(id)), 'hex'), now() - interval '2 hours', now() - interval '1 hour' from placed)
       select id, stage from placed`,
      [orgId],
    )
    expect(rows).toHaveLength(14)
    const stageOf = new Map(rows.map((row) => [row.id, row.stage]))
    const named = (await unclaimed()).map((server) => stageOf.get(server.server_id))
    expect(named.sort()).toEqual(['managed', 'ready_paused', 'rebuilding', 'verifying'])
  })

  it('reaches a server past a hundred that are on their way to their customers', async () => {
    await db.query(
      `with servers as (insert into public.managed_servers (org_id, provider) select $1, 'contabo' from generate_series(1, 100) returning id),
            leaving as (insert into public.ops_allocations (server_id, org_id, stage) select id, $1, 'draining' from servers returning server_id)
       insert into public.ops_agents (server_id, org_id, generation, token_hash, opened_at, expires_at)
       select server_id, $1, 1, encode(sha256(uuid_send(server_id)), 'hex'), now() - interval '20 hours', now() - interval '3 hours' from leaving`,
      [orgId],
    )
    const server = await adopted()
    await tokenFor(server)
    await expire(server)
    expect((await unclaimed()).map((named) => named.server_id)).toEqual([server])
  })

  it('takes a hundred at a time, the oldest first, and reaches the rest at the next asking', async () => {
    const servers = await db.query<{ id: string }>(
      `insert into public.managed_servers (org_id, provider) select $1, 'contabo' from generate_series(1, 101) returning id`,
      [orgId],
    )
    await db.query(`insert into public.ops_allocations (server_id, org_id) select unnest($1::uuid[]), $2`, [servers.rows.map((row) => row.id), orgId])
    await db.query(
      `insert into public.ops_agents (server_id, org_id, generation, token_hash, opened_at, expires_at)
       select id, $2, 1, encode(sha256(uuid_send(id)), 'hex'), now() - interval '20 hours', now() - n * interval '1 minute'
         from unnest($1::uuid[]) with ordinality as each (id, n)`,
      [servers.rows.map((row) => row.id), orgId],
    )
    const first = await unclaimed()
    expect(first).toHaveLength(100)
    expect(await unclaimed()).toMatchObject([{ server_id: servers.rows[0]?.id }])
  })
})

describe('who may open, enroll and end', () => {
  it('lets the product’s server open, enroll and ask, Rust Ops end, and nobody else anything', async () => {
    const calls = [
      [`select * from public.ops_agent_open($1, 1, 60)`, 'server'],
      [`select public.ops_agent_end($1)`, 'ops'],
      [`select * from public.ops_agent_enroll($1, repeat('a', 64), repeat('b', 64))`, 'server'],
      [`select * from public.ops_agent_standing($1::uuid::text)`, 'server'],
      [`select * from public.ops_agents_unclaimed() where server_id = $1`, 'server'],
    ] as const
    const server = await adopted()
    for (const [sql, who] of calls) {
      const asked = {
        ops: await ops(() => attempt(db, sql, [server])),
        server: await serve(() => attempt(db, sql, [server])),
        person: await asUser(db, user, () => attempt(db, sql, [server])),
        visitor: await asAnon(db, () => attempt(db, sql, [server])),
      }
      const refused = Object.entries(asked).filter(([, res]) => !res.ok && res.code === PERMISSION_DENIED)
      expect({ sql, refused: refused.map(([name]) => name) }).toEqual({ sql, refused: ['ops', 'server', 'person', 'visitor'].filter((name) => name !== who) })
    }
  })

  it('shows no person and no visitor a row, nor would it if a grant to them came back', async () => {
    for (const run of [<T>(fn: () => Promise<T>) => asUser(db, user, fn), <T>(fn: () => Promise<T>) => asAnon(db, fn)]) {
      expect(await run(() => attempt(db, `select * from public.ops_agents`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
    await hosted(await adopted())
    await db.exec(`grant select on public.ops_agents to authenticated`)
    try {
      expect((await asUser(db, user, () => db.query(`select id from public.ops_agents`))).rows).toEqual([])
    } finally {
      await db.exec(`revoke select on public.ops_agents from authenticated`)
    }
  })

  it('reads its rows by the server and by the key through an index', async () => {
    const indexes = await db.query<{ indexdef: string }>(`select indexdef from pg_indexes where tablename = 'ops_agents' order by indexname`)
    const all = indexes.rows.map((row) => row.indexdef).join('\n')
    expect(all).toMatch(/\(server_id\)/)
    expect(all).toMatch(/\(public_key\)/)
    expect(all).toMatch(/\(token_hash\)/)
  })
})

describe('the migration', () => {
  it('runs twice and keeps who is in', async () => {
    const server = await adopted()
    const key = await hosted(server)
    await db.exec(readMigration('0047_ops_agents.sql'))
    expect(await standing(key)).toHaveLength(1)
  })

  it('refuses to run before the authority it ends with', async () => {
    const early = await freshDatabase({ through: '0038_account_erasure.sql' })
    await expect(early.exec(readMigration('0047_ops_agents.sql'))).rejects.toMatchObject({ code: NOT_IN_PREREQUISITE_STATE })
    await early.close()
  }, 60_000)
})

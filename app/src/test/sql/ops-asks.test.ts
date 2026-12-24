import { randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { moveServer, SOMEONE } from './ops-move'
import { hostSeen, reportBehind } from './ops-report'

/**
 * The moves that are a person's (migration 0051, ADR-221, W-220 (١), W-276, W-312): an owner asks with their own
 * session, and the database reads who they are, whose server it is and how lately they signed in; an operator sends a
 * failed step on, or says what became of a reinstall nobody answered for. Rust Ops makes none of them. The owner's door
 * is granted to nobody by the migration, so each case that asks through it opens it first.
 */

const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const NOT_IN_PREREQUISITE_STATE = '55000'
const MIGRATION = '0051_ops_asks.sql'
const ASK_GRANT = 'grant execute on function public.ops_ask(uuid, bigint, text) to authenticated'
const ASK_REVOKE = 'revoke execute on function public.ops_ask(uuid, bigint, text) from authenticated'

type Move = readonly [event: string, to: string]
const TO_SEALED: readonly Move[] = [
  ['request_handover', 'handover_requested'],
  ['intake_frozen', 'draining'],
  ['drained', 'sealed'],
]
const TO_SETUP: readonly Move[] = [...TO_SEALED, ['access_revoked', 'customer_setup']]
const TO_SELF: readonly Move[] = [...TO_SETUP, ['customer_host_verified', 'self_managed']]
const TO_APPROVED: readonly Move[] = [...TO_SELF, ['approve_restore', 'restore_approved']]
const TO_REBUILDING: readonly Move[] = [...TO_APPROVED, ['reinstall_submitted', 'rebuilding']]
const TO_VERIFYING: readonly Move[] = [...TO_REBUILDING, ['reinstall_verified', 'verifying']]
const TO_READY: readonly Move[] = [...TO_VERIFYING, ['restored', 'ready_paused']]

type Authority = { stage: string; revision: number; generation: number }

let db: PGlite
let owner: TestUser
let stranger: TestUser
let orgId: string

const orgOf = async (user: TestUser): Promise<string> =>
  (await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])).rows[0]?.org_id ?? ''

async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

async function authorityOf(server: string): Promise<Authority> {
  const found = (await db.query<Authority>(`select stage, revision, generation from public.ops_allocations where server_id = $1`, [server])).rows[0]
  if (!found) throw new Error(`${server} is not in the journal`)
  return found
}

async function walk(server: string, moves: readonly Move[]): Promise<void> {
  for (const [event, to] of moves) {
    const { revision } = await authorityOf(server)
    await reportBehind(db, server, revision, event, to)
    const verdict = await moveServer(db, server, revision, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
  }
}

async function serverAfter(moves: readonly Move[]): Promise<string> {
  const made = await asServiceRole(db, () =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = made.rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  await walk(server, moves)
  return server
}

const secondsAgo = (seconds: number): number => Math.floor(Date.now() / 1000) - seconds
/** What Supabase Auth writes of a session signed in to with a password a minute ago. */
const LATELY = { amr: [{ method: 'password', timestamp: secondsAgo(60) }] }
const LONG_AGO = { amr: [{ method: 'password', timestamp: secondsAgo(660) }] }

/** The owner's door, asked with `user`'s own session from the revision the server stands at. */
async function ask(server: string, what: string, { user = owner, claims = LATELY as object, seen }: { user?: TestUser; claims?: object; seen?: number } = {}): Promise<string | undefined> {
  const revision = seen ?? (await authorityOf(server)).revision
  const res = await asUser(db, user, () => db.query<{ verdict: string }>(`select public.ops_ask($1, $2, $3) as verdict`, [server, revision, what]), claims)
  return res.rows[0]?.verdict
}

const serverSays = async (sql: string, params: unknown[]): Promise<string | undefined> =>
  (await asServiceRole(db, () => db.query<{ verdict: string }>(sql, params))).rows[0]?.verdict

const resume = async (server: string, { org = orgId, seen, by = SOMEONE as string | null }: { org?: string; seen?: number; by?: string | null } = {}) =>
  serverSays(`select public.ops_resume($1, $2, $3, $4) as verdict`, [server, org, seen ?? (await authorityOf(server)).revision, by])

const found = async (server: string, taken: boolean | null, { org = orgId, seen, by = SOMEONE as string | null }: { org?: string; seen?: number; by?: string | null } = {}) =>
  serverSays(`select public.ops_reinstall_found($1, $2, $3, $4, $5) as verdict`, [server, org, seen ?? (await authorityOf(server)).revision, by, taken])

const lastMove = async (server: string) =>
  (await db.query(`select event, to_stage, asked_by from public.ops_authority_moves where server_id = $1 order by revision desc limit 1`, [server])).rows[0]

type Reserved = { verdict: string; intent_id: number; claim_version: number }
async function reserveReinstall(server: string, attemptNo = 1): Promise<Reserved> {
  const { generation } = await authorityOf(server)
  const row = (await ops(() => db.query<Reserved>(`select * from public.ops_reserve($1, $2, 'reinstall', $3, 'ops-a', 120)`, [server, generation, attemptNo]))).rows[0]
  if (!row) throw new Error('ops_reserve returned no row')
  return row
}
const settle = async ({ intent_id, claim_version }: Reserved, outcome: string): Promise<boolean | undefined> =>
  (await ops(() => db.query<{ written: boolean }>(`select public.ops_settle($1, $2, $3, null) as written`, [intent_id, claim_version, outcome]))).rows[0]?.written

const newKey = (): string => randomBytes(32).toString('hex')
async function tokenFor(server: string): Promise<string> {
  const { generation } = await authorityOf(server)
  const row = (await asServiceRole(db, () => db.query<{ token: string }>(`select token from public.ops_agent_open($1, $2, 1440)`, [server, generation]))).rows[0]
  if (!row?.token) throw new Error('no token was opened')
  return row.token
}
const bring = async (server: string, token: string, key = newKey()): Promise<string | undefined> =>
  serverSays(`select verdict from public.ops_agent_enroll($1, $2, $3)`, [server, token, key])
/** The day a token was opened for, over. */
const spendItsDay = (server: string) =>
  db.query(`update public.ops_agents set opened_at = opened_at - interval '25 hours', expires_at = expires_at - interval '25 hours' where server_id = $1 and ended_at is null`, [server])

beforeAll(async () => {
  db = await freshDatabase()
  owner = await createUser(db, 'asks-owner@example.com')
  stranger = await createUser(db, 'asks-stranger@example.com')
  orgId = await orgOf(owner)
})

afterAll(async () => {
  await db.close()
})

describe('an owner', () => {
  beforeEach(() => db.exec(ASK_GRANT))
  afterEach(() => db.exec(ASK_REVOKE))

  it('asks for each of their four moves, which is made at once and kept in their name', async () => {
    const server = await serverAfter([])
    const asked = async (what: string, stage: string) => {
      expect(await ask(server, what)).toBe('moved')
      expect(await lastMove(server)).toEqual({ event: what, to_stage: stage, asked_by: owner.id })
    }
    await asked('request_handover', 'handover_requested')
    await asked('cancel', 'managed')
    await asked('request_handover', 'handover_requested')
    await walk(server, TO_SELF.slice(1))
    expect(await lastMove(server)).toMatchObject({ event: 'customer_host_verified', asked_by: null })
    await asked('approve_restore', 'restore_approved')
    await asked('cancel', 'self_managed')
    await asked('approve_restore', 'restore_approved')
    await walk(server, TO_READY.slice(TO_APPROVED.length))
    await asked('resume', 'managed')
  })

  it('begins nothing on a session signed in to more than ten minutes ago, however lately it was renewed', async () => {
    const server = await serverAfter([])
    for (const claims of [
      LONG_AGO,
      {},
      { amr: null },
      { amr: 'password' },
      { amr: ['password'] },
      { amr: [{ method: 'password' }] },
      { amr: [{ method: 'password', timestamp: String(secondsAgo(5)) }] },
      { amr: [{ method: 'token_refresh', timestamp: secondsAgo(5) }, ...LONG_AGO.amr] },
      { amr: [{ method: 'anonymous', timestamp: secondsAgo(5) }] },
      { amr: [{ method: 'a way added later', timestamp: secondsAgo(5) }] },
    ]) {
      expect(await ask(server, 'request_handover', { claims }), JSON.stringify(claims)).toBe('sign_in')
    }
    expect(await authorityOf(server)).toEqual({ stage: 'managed', revision: 0, generation: 1 })
    for (const [moves, what] of [
      [TO_SELF, 'approve_restore'],
      [TO_READY, 'resume'],
    ] as const) {
      expect(await ask(await serverAfter(moves), what, { claims: LONG_AGO }), what).toBe('sign_in')
    }
  })

  it('signs in as Supabase Auth records it, with a password, with Google or with a second factor', async () => {
    for (const method of ['password', 'oauth', 'otp', 'magiclink', 'recovery', 'passkey', 'sso/saml', 'totp', 'mfa/phone', 'mfa/webauthn', 'mfa/recovery_code']) {
      const server = await serverAfter([])
      const claims = { amr: [{ method, timestamp: secondsAgo(5) }, ...LONG_AGO.amr] }
      expect(await ask(server, 'request_handover', { claims }), method).toBe('moved')
    }
  })

  it('calls a handover off without signing in again, at every stage before the company let go', async () => {
    for (const steps of [1, 2, 3]) {
      const server = await serverAfter(TO_SEALED.slice(0, steps))
      expect(await ask(server, 'cancel', { claims: LONG_AGO }), String(steps)).toBe('moved')
      expect((await authorityOf(server)).stage).toBe('managed')
    }
  })

  it('moves nothing from a revision that is no longer the server’s', async () => {
    const server = await serverAfter(TO_SEALED.slice(0, 1))
    for (const seen of [0, 2]) expect(await ask(server, 'cancel', { seen })).toBe('stale')
    // an ask sent twice is one: the second is of a server that moved
    expect(await ask(server, 'cancel', { seen: 1 })).toBe('moved')
    expect(await ask(server, 'cancel', { seen: 1 })).toBe('stale')
  })

  it('does not call off a return whose reinstall may have begun', async () => {
    const server = await serverAfter(TO_APPROVED)
    const sent = await reserveReinstall(server)
    expect(await ask(server, 'cancel')).toBe('unsettled')
    expect(await settle(sent, 'unknown')).toBe(true)
    expect(await ask(server, 'cancel')).toBe('unsettled')
    expect(await found(server, true)).toBe('written')
    expect(await ask(server, 'cancel')).toBe('sent')
  })

  it('is refused by name for an ask their server has no arrow for, or a word that is none of theirs', async () => {
    const server = await serverAfter([])
    const tried = (what: string | null) => asUser(db, owner, () => attempt(db, `select public.ops_ask($1, 0, $2)`, [server, what]), LATELY)
    for (const what of ['cancel', 'approve_restore', 'resume', 'intake_frozen', 'access_revoked', 'resume_from_review', '', null]) {
      expect(await tried(what), String(what)).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
    expect((await authorityOf(server)).revision).toBe(0)
    // a step that failed is sent on by who looked at it, never by the owner's asking, though the diagram has the arrow
    const failed = await serverAfter([...TO_REBUILDING, ['rebuild_failed', 'needs_review_rebuilding']])
    await expect(ask(failed, 'resume_from_review')).rejects.toMatchObject({ code: INVALID_PARAMETER })
  })

  it('is the only one heard: a stranger, an administrator of the organization and a server that is not there read alike', async () => {
    const server = await serverAfter([])
    const member = await createUser(db, `asks-member-${newKey().slice(0, 8)}@example.com`)
    for (const role of ['admin', 'member', 'viewer']) {
      await db.query(`delete from public.memberships where user_id = $1 and org_id = $2`, [member.id, orgId])
      await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, $3)`, [orgId, member.id, role])
      expect(await ask(server, 'request_handover', { user: member }), role).toBe('unadopted')
    }
    expect(await ask(server, 'request_handover', { user: stranger })).toBe('unadopted')
    expect(await ask(randomUuid(), 'request_handover', { seen: 0 })).toBe('unadopted')
    expect((await authorityOf(server)).revision).toBe(0)
  })

  it('is a person with a session: the role alone asks nothing', async () => {
    const server = await serverAfter([])
    await db.exec('set role authenticated')
    const tried = await attempt(db, `select public.ops_ask($1, 0, 'request_handover')`, [server])
    await db.exec('reset role')
    expect(tried).toMatchObject({ ok: false, code: PERMISSION_DENIED })
  })
})

const randomUuid = (): string => crypto.randomUUID()

describe('whose move it is', () => {
  it('is never Rust Ops’ to make for a person, at any arrow of theirs', async () => {
    const theirs: readonly [readonly Move[], Move][] = [
      [[], ['request_handover', 'handover_requested']],
      [TO_SEALED, ['cancel', 'managed']],
      [TO_SELF, ['approve_restore', 'restore_approved']],
      [TO_APPROVED, ['cancel', 'self_managed']],
      [TO_READY, ['resume', 'managed']],
      [[...TO_SETUP, ['setup_failed', 'needs_review_customer_setup']], ['resume_from_review', 'customer_setup']],
      [[...TO_REBUILDING, ['rebuild_failed', 'needs_review_rebuilding']], ['resume_from_review', 'rebuilding']],
      [[...TO_VERIFYING, ['restore_failed', 'needs_review_verifying']], ['resume_from_review', 'verifying']],
    ]
    for (const [moves, [event, to]] of theirs) {
      const server = await serverAfter(moves)
      const at = await authorityOf(server)
      const tried = await ops(() => attempt(db, `select public.ops_move($1, $2, $3, $4)`, [server, at.revision, event, to]))
      expect(tried, `${event} to ${to}`).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      expect(await authorityOf(server)).toEqual(at)
    }
  })

  it('is never a person’s for what only a fact of ours stands behind', async () => {
    const server = await serverAfter(TO_SEALED)
    const tried = await attempt(db, `select public.ops_move_by($1, 3, 'access_revoked', 'customer_setup', $2)`, [server, SOMEONE])
    expect(tried).toMatchObject({ ok: false, code: PERMISSION_DENIED })
  })

  it('is read of every arrow in the diagram, each of a person’s leading to one place', async () => {
    const arrows = await db.query<{ from_stage: string; event: string; to_stage: string; leads: string | null }>(
      `select e.from_stage, e.event, e.to_stage, public.ops_leads_to(e.from_stage, e.event) as leads
         from public.ops_authority_edges() e where public.ops_is_a_persons(e.from_stage, e.event)`,
    )
    expect(arrows.rows).toHaveLength(11)
    for (const { from_stage, event, to_stage, leads } of arrows.rows) expect(leads, `${from_stage} ${event}`).toBe(to_stage)
  })
})

describe('a step that failed', () => {
  const FAILED: readonly [readonly Move[], string][] = [
    [[...TO_SETUP, ['setup_failed', 'needs_review_customer_setup']], 'customer_setup'],
    [[...TO_REBUILDING, ['rebuild_failed', 'needs_review_rebuilding']], 'rebuilding'],
    [[...TO_VERIFYING, ['restore_failed', 'needs_review_verifying']], 'verifying'],
  ]

  it('goes on from where it stopped, in the name of who looked', async () => {
    for (const [moves, stage] of FAILED) {
      const server = await serverAfter(moves)
      expect(await resume(server)).toBe('moved')
      expect(await lastMove(server)).toEqual({ event: 'resume_from_review', to_stage: stage, asked_by: SOMEONE })
    }
  })

  it('goes on for nobody unnamed, from no other stage, and from no revision but its own', async () => {
    const [moves] = FAILED[1] ?? [[]]
    const server = await serverAfter(moves)
    await expect(resume(server, { by: null })).rejects.toMatchObject({ code: INVALID_PARAMETER })
    expect(await resume(server, { seen: moves.length - 1 })).toBe('stale')
    expect(await resume(server, { org: await orgOf(stranger) })).toBe('unadopted')
    for (const other of [[], TO_SEALED, [...TO_SEALED.slice(0, 2), ['drained', 'needs_review_draining']] as Move[]]) {
      await expect(resume(await serverAfter(other)), other.at(-1)?.[1] ?? 'managed').rejects.toMatchObject({ code: INVALID_PARAMETER })
    }
  })

  it('gives a host that came too late its day: told to come later, then heard, then let in', async () => {
    const server = await serverAfter(TO_REBUILDING)
    const token = await tokenFor(server)
    const key = newKey()
    await walk(server, [['rebuild_failed', 'needs_review_rebuilding']])
    await spendItsDay(server)
    // it keeps asking, and nothing it says counts
    expect(await bring(server, token, key)).toBe('later')
    expect(await resume(server)).toBe('moved')
    expect(await hostSeen(db, server)).toBe('unseen')
    expect(await bring(server, token, key)).toBe('later')
    expect(await hostSeen(db, server)).toBe('heard')
    expect(await moveServer(db, server, (await authorityOf(server)).revision, 'reinstall_verified', 'verifying')).toBe('moved')
    expect(await bring(server, token, key)).toBe('enrolled')
  })

  it('gives no day to a token of another generation, one spent, or one ended', async () => {
    const [KEY, SPENT, ENDED, EARLIER] = [newKey(), 'public_key = $2, enrolled_at = now()', 'ended_at = now()', 'generation = generation - 1']
    for (const change of [SPENT, ENDED, EARLIER]) {
      const server = await serverAfter(TO_REBUILDING)
      await tokenFor(server)
      await walk(server, [['rebuild_failed', 'needs_review_rebuilding']])
      await spendItsDay(server)
      await db.query(`update public.ops_agents set ${change} where server_id = $1`, change === SPENT ? [server, KEY] : [server])
      const days = async () => (await db.query(`select expires_at from public.ops_agents where server_id = $1 order by id`, [server])).rows
      const before = await days()
      expect(await resume(server)).toBe('moved')
      expect(await days(), change).toEqual(before)
    }
  })

  it('lets no host in with a token whose day is over, at the very stage that lets one in', async () => {
    const server = await serverAfter(TO_VERIFYING)
    const token = await tokenFor(server)
    await spendItsDay(server)
    expect(await bring(server, token)).toBe('later')
    expect(await hostSeen(db, server)).not.toBe('let_in')
  })

  it('leaves the token of a server that is ours to run out as it did, and ends none a rebuild still waits by', async () => {
    const [managed, rebuilt] = [await serverAfter([]), await serverAfter(TO_REBUILDING)]
    const [spent, awaited] = [await tokenFor(managed), await tokenFor(rebuilt)]
    await spendItsDay(managed)
    await spendItsDay(rebuilt)
    expect(await bring(managed, spent)).toBe('expired')
    const named = await asServiceRole(db, () => db.query<{ server_id: string }>(`select server_id from public.ops_agents_unclaimed()`))
    expect(named.rows.map((row) => row.server_id)).toEqual([managed])
    expect(await bring(rebuilt, awaited)).toBe('later')
  })
})

describe('a reinstall nobody answered for', () => {
  const unanswered = async (): Promise<{ server: string; sent: Reserved }> => {
    const server = await serverAfter(TO_APPROVED)
    const sent = await reserveReinstall(server)
    expect(await settle(sent, 'unknown')).toBe(true)
    return { server, sent }
  }
  const intentOf = async ({ intent_id }: Reserved) =>
    (await db.query(`select outcome, settled_at is not null as settled, found_by from public.ops_intents where id = $1`, [intent_id])).rows[0]

  it('is what the person who looked says it is: taken, and the rebuild begins', async () => {
    const { server, sent } = await unanswered()
    expect(await found(server, true)).toBe('written')
    expect(await intentOf(sent)).toEqual({ outcome: 'accepted', settled: true, found_by: SOMEONE })
    expect(await moveServer(db, server, TO_APPROVED.length, 'reinstall_submitted', 'rebuilding')).toBe('moved')
  })

  it('or never taken, and what its owner approved is sent again, or called off', async () => {
    const { server, sent } = await unanswered()
    expect((await reserveReinstall(server, 2)).verdict).toBe('busy')
    expect(await found(server, false)).toBe('written')
    expect(await intentOf(sent)).toEqual({ outcome: 'refused', settled: true, found_by: SOMEONE })
    const again = await reserveReinstall(server, 2)
    expect(again.verdict).toBe('reserved')
    expect(await settle(again, 'refused')).toBe(true)
    expect(await moveServer(db, server, TO_APPROVED.length, 'cancel', 'self_managed')).toBe('moved')
  })

  it('is said once: whoever held it settles nothing after, and a second word finds nothing unknown', async () => {
    const { server, sent } = await unanswered()
    expect(await found(server, true)).toBe('written')
    expect(await settle(sent, 'refused')).toBe(false)
    expect(await found(server, false)).toBe('settled')
    expect(await intentOf(sent)).toMatchObject({ outcome: 'accepted' })
  })

  it('is said of none that may still be on its way, that is known, or of another generation', async () => {
    const server = await serverAfter(TO_APPROVED)
    expect(await found(server, true)).toBe('settled')
    const sent = await reserveReinstall(server)
    expect(await found(server, true)).toBe('settled')
    expect(await intentOf(sent)).toMatchObject({ outcome: 'reserved' })
    expect(await settle(sent, 'unknown')).toBe(true)
    await db.query(`update public.ops_intents set generation = generation - 1 where id = $1`, [sent.intent_id])
    expect(await found(server, true)).toBe('settled')
  })

  it('is never said not to have run once the system it installed was heard, though its token’s day is over', async () => {
    const { server, sent } = await unanswered()
    const token = await tokenFor(server)
    expect(await bring(server, token)).toBe('later')
    expect(await found(server, false)).toBe('settled')
    await spendItsDay(server)
    expect(await found(server, false)).toBe('settled')
    expect(await intentOf(sent)).toEqual({ outcome: 'unknown', settled: false, found_by: null })
    expect((await reserveReinstall(server, 2)).verdict).toBe('busy')
    expect(await found(server, true)).toBe('written')
  })

  it('is said by a name, of the server shown', async () => {
    const { server, sent } = await unanswered()
    await expect(found(server, true, { by: null })).rejects.toMatchObject({ code: INVALID_PARAMETER })
    await expect(found(server, null)).rejects.toMatchObject({ code: INVALID_PARAMETER })
    expect(await found(server, true, { seen: 0 })).toBe('stale')
    expect(await found(server, true, { org: await orgOf(stranger) })).toBe('unadopted')
    expect(await intentOf(sent)).toMatchObject({ outcome: 'unknown', found_by: null })
  })
})

describe('who may call the doors', () => {
  it('is nobody for the owner’s until it is granted, and the server alone for the operator’s', async () => {
    const reach = await db.query<{ name: string; roles: string[] }>(
      `select p.proname as name, array_remove(array_agg(case when has_function_privilege(r.rolname, p.oid, 'execute') then r.rolname::text end order by r.rolname), null) as roles
         from pg_proc p cross join pg_roles r
        where p.pronamespace = 'public'::regnamespace and r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
          and p.proname in ('ops_ask', 'ops_move', 'ops_move_by', 'ops_resume', 'ops_reinstall_found', 'ops_is_a_persons', 'ops_leads_to', 'ops_signed_in_lately')
        group by p.proname order by p.proname`,
    )
    expect(Object.fromEntries(reach.rows.map((door) => [door.name, door.roles]))).toEqual({
      ops_ask: [],
      ops_is_a_persons: [],
      ops_leads_to: [],
      ops_move: ['uwu_ops'],
      ops_move_by: [],
      ops_reinstall_found: ['service_role'],
      ops_resume: ['service_role'],
      ops_signed_in_lately: [],
    })
    const server = await serverAfter([])
    const asked = `select public.ops_ask($1, 0, 'request_handover')`
    for (const tried of [
      await asUser(db, owner, () => attempt(db, asked, [server]), LATELY),
      await asAnon(db, () => attempt(db, asked, [server])),
      await asServiceRole(db, () => attempt(db, asked, [server])),
      await ops(() => attempt(db, asked, [server])),
    ]) {
      expect(tried).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })
})

describe('migration 0051 itself', () => {
  it('refuses to run before 0050, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0049_portability_exports.sql' })
    await expect(early.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: NOT_IN_PREREQUISITE_STATE })
    await early.exec('rollback')
    const door = await early.query(`select to_regprocedure('public.ops_ask(uuid, bigint, text)') as fn`)
    await early.close()
    expect(door.rows).toEqual([{ fn: null }])
  }, 60_000)

  it('runs twice, over a journal in use, and keeps who asked', async () => {
    await serverAfter(TO_READY)
    const before = await db.query(`select * from public.ops_authority_moves order by server_id, revision`)
    await db.exec(readMigration(MIGRATION))
    expect((await db.query(`select * from public.ops_authority_moves order by server_id, revision`)).rows).toEqual(before.rows)
  })
})

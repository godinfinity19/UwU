import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type Attempt, type TestUser } from './harness'
import { moveServer } from './ops-move'
import { issueRelease, release, type Written } from './ops-release'
import { bootHost, reportBehind } from './ops-report'
import { retire } from './ops-retire'

/**
 * The record of what a managed server is to run (migration 0053, W-221): a release's number given once, before it is
 * signed; what was signed kept under the generation it was signed for; the newest of them offered to that server's own
 * host; and how it ended there, in that host's word, or why that host would not apply it, or that it was put off for the
 * customer's work, and since when that customer's engine has said nothing of it (migration 0054, W-321).
 */

const CHECK_VIOLATION = '23514'
const PERMISSION_DENIED = '42501'
const INVALID_PARAMETER = '22023'
const NOT_IN_PREREQUISITE_STATE = '55000'
const MIGRATION = '0053_ops_releases.sql'
const REFUSED = '0054_ops_releases_refused.sql'

/** Each reason an agent gives, from the reports the agent itself signs (`runtime/agent/tests/enrollment.rs`). */
const REASONS = (
  JSON.parse(
    readFileSync(fileURLToPath(new URL('../../../../runtime/agent/tests/contract/enrollment/requests.json', import.meta.url)), 'utf8'),
  ) as { valid: { body: string }[] }
).valid.flatMap(({ body }) => (JSON.parse(body) as { why?: string }).why ?? [])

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

async function newServer(): Promise<string> {
  const made = await asServiceRole(db, () =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [orgId]),
  )
  const server = made.rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  return server
}

const newKey = (): string => randomBytes(32).toString('hex')

/** A host of the server, let in under its generation now. Answers its key. */
async function letIn(server: string, key = newKey()): Promise<string> {
  const { rows } = await db.query<{ verdict: string }>(
    `select e.verdict from public.ops_allocations a, lateral public.ops_agent_open(a.server_id, a.generation, 60) o,
       lateral public.ops_agent_enroll(a.server_id, o.token, $2) e where a.server_id = $1`,
    [server, key],
  )
  if (rows[0]?.verdict !== 'enrolled') throw new Error(`a host of ${server}: ${rows[0]?.verdict}`)
  return key
}

const reserve = async (server: string, generation = 1): Promise<{ verdict: string; sequence: number | null }> => {
  const { rows } = await ops(() =>
    db.query<{ verdict: string; sequence: number | null }>(`select verdict, sequence from public.ops_release_reserve($1, $2)`, [server, generation]),
  )
  return rows[0] ?? { verdict: 'none', sequence: null }
}

/** The next number of a server's present generation: which release it is told to go back to. */
const wayBack = async (server: string): Promise<number | null | undefined> =>
  (
    await db.query<{ healthy: number | null }>(
      `select r.healthy from public.ops_allocations a, lateral public.ops_release_reserve(a.server_id, a.generation) r where a.server_id = $1`,
      [server],
    )
  ).rows[0]?.healthy

const KEEP = `select public.ops_release_keep($1, $2, $3, $4, $5, $6) as verdict`
const keep = async (server: string, generation: number, sequence: number, written: Written): Promise<string | undefined> => {
  const { manifest, signature, artifact } = written
  const res = await ops(() => db.query<{ verdict: string }>(KEEP, [server, generation, sequence, manifest, signature, artifact]))
  return res.rows[0]?.verdict
}

type Offered = { generation: number; manifest: string | null; signature: string | null; artifact: string | null }
const newest = async (key: string): Promise<Offered[]> =>
  (await asServiceRole(db, () => db.query<Offered>(`select * from public.ops_release_newest($1)`, [key]))).rows

const REPORT = `select * from public.ops_release_report($1, $2, $3)`
const report = async (key: string, sequence: number, ended: string): Promise<{ verdict: string; generation: number | null } | undefined> =>
  (await asServiceRole(db, () => db.query<{ verdict: string; generation: number | null }>(REPORT, [key, sequence, ended]))).rows[0]

const REFUSE = `select * from public.ops_release_refuse($1, $2, $3)`
const refuse = async (key: string, sequence: number, why: string): Promise<{ verdict: string; generation: number | null } | undefined> =>
  (await asServiceRole(db, () => db.query<{ verdict: string; generation: number | null }>(REFUSE, [key, sequence, why]))).rows[0]

const PUT_OFF = `select public.ops_release_put_off($1, $2) as verdict`
const putOff = async (server: string, sequence: number): Promise<string | undefined> =>
  (await asServiceRole(db, () => db.query<{ verdict: string }>(PUT_OFF, [server, sequence]))).rows[0]?.verdict

const UNHEARD = `select public.ops_release_unheard($1, $2, $3)`
const unheard = async (server: string, sequence: number, isUnheard: boolean): Promise<void> => {
  await asServiceRole(db, () => db.query(UNHEARD, [server, sequence, isUnheard]))
}
/** Since when each release's engine has been silent, to the microsecond, in the order of their numbers. */
const silencesOf = async (server: string): Promise<(string | null)[]> =>
  (await db.query<{ since: string | null }>(`select unheard_since::text as since from public.ops_releases where server_id = $1 order by sequence`, [server])).rows.map((row) => row.since)

const KEEP_OVER_WORK = `select public.ops_release_keep_over_work($1, $2, $3, $4, $5, $6) as verdict`
const overWorkOf = async (server: string): Promise<boolean[]> =>
  (await db.query<{ over_work: boolean }>(`select over_work from public.ops_releases where server_id = $1 order by sequence`, [server])).rows.map((row) => row.over_work)

/**
 * A server under the third of its generations, whose host was let in under the second: one release kept `before` that
 * host, one of its own (`passed`), and after them a number nothing was signed under.
 */
async function passedOn(): Promise<{ server: string; key: string; before: number; passed: number; generation: number }> {
  const server = await newServer()
  const before = await issueRelease(db, server)
  await retire(db, server)
  const key = await letIn(server)
  const passed = await issueRelease(db, server)
  const generation = await retire(db, server)
  await reserve(server, generation)
  return { server, key, before, passed, generation }
}

const endedOf = async (server: string): Promise<(string | null)[]> =>
  (await db.query<{ ended: string | null }>(`select ended from public.ops_releases where server_id = $1 order by sequence`, [server])).rows.map((row) => row.ended)

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'releases@example.test')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = org.rows[0]?.org_id ?? ''
}, 60_000)

afterAll(async () => db.close())

describe('a release’s number', () => {
  it('is the next of its server, whatever its generation, and another server counts its own', async () => {
    const server = await newServer()
    expect(await reserve(server)).toEqual({ verdict: 'reserved', sequence: 1 })
    expect(await reserve(server)).toEqual({ verdict: 'reserved', sequence: 2 })
    const generation = await retire(db, server)
    expect(await reserve(server, generation)).toEqual({ verdict: 'reserved', sequence: 3 })
    expect(await reserve(await newServer())).toEqual({ verdict: 'reserved', sequence: 1 })
  })

  it('is burned when nothing was signed under it: the next is another, and nothing is offered', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await reserve(server)
    expect(await newest(key)).toEqual([{ generation: 1, manifest: null, signature: null, artifact: null }])
    expect(await reserve(server)).toEqual({ verdict: 'reserved', sequence: 2 })
  })

  it('is given under the server’s present generation only, while the company runs it', async () => {
    const server = await newServer()
    const generation = await retire(db, server)
    expect(await reserve(server, generation - 1)).toEqual({ verdict: 'stale', sequence: null })
    expect(await reserve('00000000-0000-4000-8000-00000000dead')).toEqual({ verdict: 'unadopted', sequence: null })
    const { rows } = await db.query<{ revision: number }>(`select revision from public.ops_allocations where server_id = $1`, [server])
    await moveServer(db, server, rows[0]?.revision ?? null, 'request_handover', 'handover_requested')
    expect(await reserve(server, generation)).toEqual({ verdict: 'held', sequence: null })
  })
})

describe('the release the next one goes back to', () => {
  it('is the last its host said is healthy, whatever ended since, and still is once a handover was called off', async () => {
    const server = await newServer()
    const key = await letIn(server)
    expect(await wayBack(server)).toBeNull()
    const first = await issueRelease(db, server)
    await report(key, first, 'healthy')
    await report(key, await issueRelease(db, server), 'rolled_back')
    await report(key, await issueRelease(db, server), 'stuck')
    await issueRelease(db, server)
    expect(await wayBack(server)).toBe(first)
    await retire(db, server)
    expect(await wayBack(server)).toBe(first)
  })

  it('is none its host would not go back to, nor one before that, and is the first healthy since', async () => {
    const server = await newServer()
    const key = await letIn(server)
    for (const ended of ['healthy', 'healthy']) await report(key, await issueRelease(db, server), ended)
    await refuse(key, await issueRelease(db, server), 'expired')
    expect(await wayBack(server)).toBe(2)
    await refuse(key, await issueRelease(db, server), 'no_way_back')
    expect(await wayBack(server)).toBeNull()
    const since = await issueRelease(db, server)
    await report(key, since, 'healthy')
    expect(await wayBack(server)).toBe(since)
  })

  it('is the one that ended healthy while the next was being issued, which its host refused for going back past it', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await report(key, await issueRelease(db, server), 'healthy')
    const applied = await issueRelease(db, server)
    const tooSoon = await issueRelease(db, server)
    await report(key, applied, 'healthy')
    await refuse(key, tooSoon, 'no_way_back')
    expect(await wayBack(server)).toBe(applied)
  })

  it('is the one that ended healthy while its customer asked for the server and thought better of it', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await report(key, await issueRelease(db, server), 'healthy')
    const applied = await issueRelease(db, server)
    await retire(db, server)
    await report(key, applied, 'healthy')
    expect(await wayBack(server)).toBe(applied)
  })
})

describe('what was signed', () => {
  it('is kept once under its number: the same again is kept already, and nothing takes its place', async () => {
    const server = await newServer()
    await reserve(server)
    const written = release(server, 1, 1)
    expect(await keep(server, 1, 1, written)).toBe('kept')
    expect(await keep(server, 1, 1, written)).toBe('kept')
    expect(await keep(server, 1, 1, release(server, 1, 1))).toBe('taken')
    const { rows } = await db.query(`select manifest, signature, artifact from public.ops_releases where server_id = $1`, [server])
    expect(rows).toEqual([written])
  })

  it('is kept under a number that was given, for the generation it was given under, while that is the server’s', async () => {
    const server = await newServer()
    expect(await keep(server, 1, 1, release(server, 1, 1))).toBe('unreserved')
    await reserve(server)
    const generation = await retire(db, server)
    expect(await keep(server, 1, 1, release(server, 1, 1))).toBe('stale')
    expect(await keep(server, generation, 1, release(server, generation, 1))).toBe('unreserved')
    expect(await keep('00000000-0000-4000-8000-00000000dead', 1, 1, release(server, 1, 1))).toBe('unadopted')
  })

  it('is not kept once the server is on its way to its customer', async () => {
    const server = await newServer()
    await reserve(server)
    await moveServer(db, server, 0, 'request_handover', 'handover_requested')
    expect(await keep(server, 1, 1, release(server, 1, 1))).toBe('held')
  })

  it('says the server, the generation and the number it is kept under, and names its artifact', async () => {
    const server = await newServer()
    await reserve(server)
    const good = release(server, 1, 1)
    const wrong: readonly Written[] = [
      release(await newServer(), 1, 1),
      release(server, 2, 1),
      release(server, 1, 2),
      { ...good, artifact: good.artifact.replace('4a', '5b') },
      { ...good, manifest: good.manifest.replace('uwu-release 1', 'uwu-release 2') },
      { ...good, signature: good.signature.slice(2) },
      { ...good, signature: good.signature.replace(/^../, 'ZZ') },
      { ...good, manifest: `${good.manifest}${'restart engine\n'.repeat(300)}` },
      { ...release(server, 1, 1, 'uwu-stack 1\n'.repeat(400)) },
    ]
    for (const written of wrong) {
      const { manifest, signature, artifact } = written
      expect(await ops(() => attempt(db, KEEP, [server, 1, 1, manifest, signature, artifact]))).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
    expect(await keep(server, 1, 1, good)).toBe('kept')
  })
})

describe('the newest release of a host’s server', () => {
  it('is offered with the server’s generation to the host that is in, until that host says how it ended', async () => {
    const server = await newServer()
    const key = await letIn(server)
    expect(await newest(key)).toEqual([{ generation: 1, manifest: null, signature: null, artifact: null }])
    await issueRelease(db, server)
    const second = await issueRelease(db, server)
    const [offered] = await newest(key)
    expect(offered?.manifest).toContain(`sequence ${second}\n`)
    expect(offered).toMatchObject({ generation: 1, signature: expect.stringMatching(/^[0-9a-f]{128}$/), artifact: expect.stringMatching(/^uwu-stack 1\n/) })

    expect(await report(key, second, 'healthy')).toEqual({ verdict: 'written', generation: 1 })

    // the older one is not offered in its place: a host never goes back by itself
    expect(await newest(key)).toEqual([{ generation: 1, manifest: null, signature: null, artifact: null }])
  })

  it('is never one of a generation that has passed, nor offered while the server is on its way to its customer', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await issueRelease(db, server)
    const generation = await retire(db, server)
    const none = [{ generation, manifest: null, signature: null, artifact: null }]
    expect(await newest(key)).toEqual(none)
    await issueRelease(db, server)
    expect((await newest(key))[0]?.manifest).toContain(`generation ${generation}\n`)
    const { rows } = await db.query<{ revision: number }>(`select revision from public.ops_allocations where server_id = $1`, [server])
    await moveServer(db, server, rows[0]?.revision ?? null, 'request_handover', 'handover_requested')
    expect(await newest(key)).toEqual(none)
  })

  it('is another server’s to nobody, and a key that is not in is told nothing', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await issueRelease(db, server)
    const another = await letIn(await newServer())
    expect(await newest(another)).toEqual([{ generation: 1, manifest: null, signature: null, artifact: null }])
    expect(await newest(newKey())).toEqual([])
    await db.query(`select public.ops_agent_end($1)`, [server])
    expect(await newest(key)).toEqual([])
  })
})

describe('a host’s report', () => {
  it('is kept once against its release: the same word again is the same report, another changes nothing', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await issueRelease(db, server)
    expect(await report(key, sequence, 'rolled_back')).toEqual({ verdict: 'written', generation: 1 })
    expect(await report(key, sequence, 'rolled_back')).toEqual({ verdict: 'written', generation: 1 })
    expect(await report(key, sequence, 'healthy')).toEqual({ verdict: 'settled', generation: 1 })
    expect(await endedOf(server)).toEqual(['rolled_back'])
  })

  it('is refused to a host that was turned away, and to a key that was never in', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await issueRelease(db, server)
    // the host that took its place is the one that is heard
    const next = await letIn(server)
    expect(await report(key, sequence, 'healthy')).toEqual({ verdict: 'refused', generation: null })
    expect(await report(newKey(), sequence, 'healthy')).toEqual({ verdict: 'refused', generation: null })
    expect(await endedOf(server)).toEqual([null])
    expect(await report(next, sequence, 'healthy')).toEqual({ verdict: 'written', generation: 1 })
  })

  it('is of a release kept for its own server since it was let in, whatever the generation is by then, and of no other', async () => {
    const { server, key, before, passed, generation } = await passedOn()
    expect(await report(key, passed, 'healthy')).toEqual({ verdict: 'written', generation })
    expect(await report(key, passed, 'healthy')).toEqual({ verdict: 'written', generation })
    for (const sequence of [before, passed + 1, 99]) {
      expect(await report(key, sequence, 'healthy')).toEqual({ verdict: 'unknown', generation })
    }
    expect(await endedOf(server)).toEqual([null, 'healthy', null])
  })

  it('says one of three words', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await issueRelease(db, server)
    for (const ended of ['applied', '', null]) {
      expect(await asServiceRole(db, () => attempt(db, REPORT, [key, sequence, ended]))).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    }
  })
})

describe('a release its host will not apply', () => {
  const saidOf = async (server: string): Promise<unknown> =>
    (await db.query(`select ended, refusal, reported_at is not null as reported from public.ops_releases where server_id = $1`, [server])).rows

  it('is kept as refused with each reason an agent gives, and is offered no more', async () => {
    expect(REASONS.length).toBeGreaterThan(0)
    for (const why of REASONS) {
      const server = await newServer()
      const key = await letIn(server)
      const sequence = await issueRelease(db, server)
      expect({ why, said: await refuse(key, sequence, why) }).toEqual({ why, said: { verdict: 'written', generation: 1 } })
      expect(await saidOf(server)).toEqual([{ ended: 'refused', refusal: why, reported: true }])
      expect(await newest(key)).toEqual([{ generation: 1, manifest: null, signature: null, artifact: null }])
    }
  })

  it('is said once: the same again is the same report, and no other word takes its place, nor it another’s', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const first = await issueRelease(db, server)
    expect(await refuse(key, first, 'expired')).toEqual({ verdict: 'written', generation: 1 })
    expect(await refuse(key, first, 'expired')).toEqual({ verdict: 'written', generation: 1 })
    expect(await refuse(key, first, 'unsigned')).toEqual({ verdict: 'settled', generation: 1 })
    expect(await report(key, first, 'healthy')).toEqual({ verdict: 'settled', generation: 1 })
    const second = await issueRelease(db, server)
    await report(key, second, 'stuck')
    expect(await refuse(key, second, 'expired')).toEqual({ verdict: 'settled', generation: 1 })
    expect(await endedOf(server)).toEqual(['refused', 'stuck'])
  })

  it('is refused to a host that was turned away, and to a key that was never in', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await issueRelease(db, server)
    await letIn(server)
    expect(await refuse(key, sequence, 'expired')).toEqual({ verdict: 'refused', generation: null })
    expect(await refuse(newKey(), sequence, 'expired')).toEqual({ verdict: 'refused', generation: null })
    expect(await endedOf(server)).toEqual([null])
  })

  it('is one kept for its own server since it was let in, whatever the generation is by then, and no other', async () => {
    const { server, key, before, passed, generation } = await passedOn()
    expect(await refuse(key, passed, 'no_way_back')).toEqual({ verdict: 'written', generation })
    for (const sequence of [before, passed + 1, 99]) {
      expect(await refuse(key, sequence, 'expired')).toEqual({ verdict: 'unknown', generation })
    }
    expect(await endedOf(server)).toEqual([null, 'refused', null])
  })

  it('is refused for a reason of the list and no other, and no other word has one', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await issueRelease(db, server)
    for (const why of ['busy', 'because', '', null]) {
      expect(await asServiceRole(db, () => attempt(db, REFUSE, [key, sequence, why]))).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
    // said at the other door it would have no reason
    expect(await asServiceRole(db, () => attempt(db, REPORT, [key, sequence, 'refused']))).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    const byHand = `update public.ops_releases set ended = $2, refusal = $3, reported_at = case when $2::text is null then null else now() end where server_id = $1`
    for (const [ended, why] of [['refused', null], ['healthy', 'expired'], ['customer_busy', 'expired'], [null, 'expired']]) {
      expect(await attempt(db, byHand, [server, ended, why])).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    }
    expect(await endedOf(server)).toEqual([null])
  })
})

describe('a release put off for its customer’s work', () => {
  it('ends in a word of its own, is offered no more, and closes nothing for the next one', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const healthy = await issueRelease(db, server)
    await report(key, healthy, 'healthy')
    const waited = await issueRelease(db, server)
    expect(await putOff(server, waited)).toBe('written')
    const { rows } = await db.query(`select ended, refusal, reported_at is not null as reported from public.ops_releases where server_id = $1 and sequence = $2`, [server, waited])
    expect(rows).toEqual([{ ended: 'customer_busy', refusal: null, reported: true }])
    expect(await newest(key)).toEqual([{ generation: 1, manifest: null, signature: null, artifact: null }])

    const next = await ops(() => db.query(`select * from public.ops_release_reserve($1, 1)`, [server]))
    expect(next.rows).toEqual([{ verdict: 'reserved', sequence: waited + 1, healthy }])
    expect(await keep(server, 1, waited + 1, release(server, 1, waited + 1))).toBe('kept')
    expect((await newest(key))[0]?.manifest).toContain(`sequence ${waited + 1}\n`)
  })

  it('is put off once: a host that said how it ended is not overruled, nor is it by a host', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const applied = await issueRelease(db, server)
    await report(key, applied, 'healthy')
    expect(await putOff(server, applied)).toBe('settled')
    const waited = await issueRelease(db, server)
    expect(await putOff(server, waited)).toBe('written')
    expect(await putOff(server, waited)).toBe('written')
    expect(await report(key, waited, 'healthy')).toEqual({ verdict: 'settled', generation: 1 })
    expect(await refuse(key, waited, 'expired')).toEqual({ verdict: 'settled', generation: 1 })
    expect(await endedOf(server)).toEqual(['healthy', 'customer_busy'])
  })

  it('is one kept for its own server under the present generation, and no other', async () => {
    const server = await newServer()
    const passed = await issueRelease(db, server)
    const generation = await retire(db, server)
    await reserve(server, generation)
    for (const sequence of [passed, passed + 1, 99]) expect(await putOff(server, sequence)).toBe('unknown')
    expect(await putOff('00000000-0000-4000-8000-00000000dead', 1)).toBe('unknown')
    expect(await endedOf(server)).toEqual([null, null])
  })

  it('is no word a host may say', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const sequence = await issueRelease(db, server)
    expect(await asServiceRole(db, () => attempt(db, REPORT, [key, sequence, 'customer_busy']))).toMatchObject({ ok: false, code: INVALID_PARAMETER })
    expect(await asServiceRole(db, () => attempt(db, REFUSE, [key, sequence, 'customer_busy']))).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await endedOf(server)).toEqual([null])
  })
})

describe('a release whose customer’s engine says nothing', () => {
  it('keeps since when, however often it is asked, until the engine answers; the next silence begins anew', async () => {
    const server = await newServer()
    const sequence = await issueRelease(db, server)
    expect(await silencesOf(server)).toEqual([null])
    await unheard(server, sequence, true)
    const [since] = await silencesOf(server)
    expect(since).toEqual(expect.any(String))
    await unheard(server, sequence, true)
    expect(await silencesOf(server)).toEqual([since])

    await unheard(server, sequence, false)
    expect(await silencesOf(server)).toEqual([null])
    await unheard(server, sequence, true)
    const [again] = await silencesOf(server)
    expect(again).toEqual(expect.any(String))
    expect(again).not.toBe(since)
  })

  it('is one kept for its own server under the present generation that has not ended, and no other', async () => {
    const server = await newServer()
    const passed = await issueRelease(db, server)
    const generation = await retire(db, server)
    const empty = (await reserve(server, generation)).sequence ?? 0
    const ended = await issueRelease(db, server)
    await putOff(server, ended)
    const waits = await issueRelease(db, server)
    const after = await issueRelease(db, server)
    const other = await newServer()
    for (let sequence = 1; sequence <= after; sequence += 1) await issueRelease(db, other)

    for (const sequence of [passed, empty, ended, waits, 99]) await unheard(server, sequence, true)
    expect(await silencesOf(server)).toEqual([null, null, null, expect.any(String), null])
    expect(await silencesOf(other)).toEqual([null, null, null, null, null])
  })
})

describe('a release its operator lets run over the customer’s work', () => {
  it('says so on its row, and is kept by the rules of any other', async () => {
    const server = await newServer()
    await reserve(server)
    await reserve(server)
    const keepOverWork = async (sequence: number, { manifest, signature, artifact }: Written): Promise<string | undefined> =>
      (await ops(() => db.query<{ verdict: string }>(KEEP_OVER_WORK, [server, 1, sequence, manifest, signature, artifact]))).rows[0]?.verdict
    const written = release(server, 1, 2)
    expect(await keep(server, 1, 1, release(server, 1, 1))).toBe('kept')
    expect(await keepOverWork(2, written)).toBe('kept')
    expect(await keepOverWork(2, written)).toBe('kept')
    expect(await overWorkOf(server)).toEqual([false, true])

    // nothing is marked that was not kept
    expect(await keepOverWork(1, release(server, 1, 1))).toBe('taken')
    expect(await keepOverWork(3, release(server, 1, 3))).toBe('unreserved')
    await retire(db, server)
    expect(await keepOverWork(1, release(server, 1, 1))).toBe('stale')
    expect(await overWorkOf(server)).toEqual([false, true])
  })
})

describe('who holds the releases', () => {
  const RESERVE = `select * from public.ops_release_reserve($1, 1)`
  const NEWEST = `select * from public.ops_release_newest($1)`

  it('gives Rust Ops the number and the keeping, and the product the offer, the report and the putting off, each its own alone', async () => {
    const server = await newServer()
    const key = await letIn(server)
    const { manifest, signature, artifact } = release(server, 1, 1)
    const doors: readonly (readonly [string, unknown[]])[] = [
      [RESERVE, [server]],
      [KEEP, [server, 1, 1, manifest, signature, artifact]],
      [NEWEST, [key]],
      [REPORT, [key, 1, 'healthy']],
      [REFUSE, [key, 1, 'expired']],
      [KEEP_OVER_WORK, [server, 1, 1, manifest, signature, artifact]],
      [PUT_OFF, [server, 1]],
      [UNHEARD, [server, 1, true]],
    ]
    const asks = async (run: (sql: string, params: unknown[]) => Promise<Attempt>): Promise<(string | boolean | null)[]> => {
      const heard = []
      for (const [sql, params] of doors) {
        const res = await run(sql, params)
        heard.push(res.ok || res.code)
      }
      return heard
    }
    const no = PERMISSION_DENIED
    expect(await asks((sql, params) => ops(() => attempt(db, sql, params)))).toEqual([true, true, no, no, no, true, no, no])
    expect(await asks((sql, params) => asServiceRole(db, () => attempt(db, sql, params)))).toEqual([no, no, true, true, true, no, true, true])
    expect(await asks((sql, params) => asUser(db, user, () => attempt(db, sql, params)))).toEqual([no, no, no, no, no, no, no, no])
    expect(await asks((sql, params) => asAnon(db, () => attempt(db, sql, params)))).toEqual([no, no, no, no, no, no, no, no])
  })

  it('keeps the table from everyone but the server, which only reads it', async () => {
    const read = `select count(*) from public.ops_releases`
    expect(await asServiceRole(db, () => attempt(db, read))).toMatchObject({ ok: true })
    for (const refused of [
      await ops(() => attempt(db, read)),
      await asUser(db, user, () => attempt(db, read)),
      await asAnon(db, () => attempt(db, read)),
      await asServiceRole(db, () => attempt(db, `update public.ops_releases set ended = 'healthy', reported_at = now()`)),
      await asServiceRole(db, () => attempt(db, `delete from public.ops_releases`)),
    ]) {
      expect(refused).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })
})

describe('a server that comes back', () => {
  const TO_VERIFYING = [
    ['request_handover', 'handover_requested'],
    ['intake_frozen', 'draining'],
    ['drained', 'sealed'],
    ['access_revoked', 'customer_setup'],
    ['customer_host_verified', 'self_managed'],
    ['approve_restore', 'restore_approved'],
    ['reinstall_submitted', 'rebuilding'],
    ['reinstall_verified', 'verifying'],
  ] as const
  const READY = TO_VERIFYING.length

  /** A server whose rebuild was verified and whose new host is in. */
  async function comingBack(server?: string): Promise<string> {
    server ??= await newServer()
    for (const [revision, [event, to]] of TO_VERIFYING.entries()) {
      await reportBehind(db, server, revision, event, to)
      const verdict = await moveServer(db, server, revision, event, to)
      if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
    }
    if ((await bootHost(db, server)) !== 'enrolled') throw new Error(`the host of ${server} is not in`)
    return server
  }
  const keyOf = async (server: string): Promise<string> =>
    (await db.query<{ public_key: string }>(`select public_key from public.ops_agents where server_id = $1 and ended_at is null`, [server])).rows[0]?.public_key ?? ''
  const restored = (server: string): Promise<string> => moveServer(db, server, READY, 'restored', 'ready_paused')

  it('waits until its host says that the newest release it was given is healthy', async () => {
    const server = await comingBack()
    const key = await keyOf(server)
    const failed = await issueRelease(db, server)
    expect(await restored(server)).toBe('unapplied')
    await report(key, failed, 'rolled_back')
    expect(await restored(server)).toBe('unapplied')
    await refuse(key, await issueRelease(db, server), 'expired')
    expect(await restored(server)).toBe('unapplied')
    await putOff(server, await issueRelease(db, server))
    expect(await restored(server)).toBe('unapplied')
    const next = await issueRelease(db, server)
    expect(await restored(server)).toBe('unapplied')
    await report(key, next, 'healthy')
    expect(await restored(server)).toBe('moved')
  })

  it('stands on its host alone while no release was kept for it', async () => {
    const server = await comingBack()
    await reserve(server, 3)
    expect(await restored(server)).toBe('moved')
  })

  it('waits for nothing an earlier generation was given: that host is gone', async () => {
    const server = await newServer()
    await issueRelease(db, server)
    expect(await restored(await comingBack(server))).toBe('moved')
  })

  it('is told nothing of a release from before its reinstall: its host never had it', async () => {
    const server = await newServer()
    const before = await issueRelease(db, server)
    await comingBack(server)
    const key = await keyOf(server)
    expect(await report(key, before, 'healthy')).toMatchObject({ verdict: 'unknown' })
    expect(await refuse(key, before, 'expired')).toMatchObject({ verdict: 'unknown' })
  })

  it('goes back to nothing from before its reinstall, and once its return is over to what was healthy since', async () => {
    const server = await newServer()
    await report(await letIn(server), await issueRelease(db, server), 'healthy')
    await comingBack(server)
    expect(await wayBack(server)).toBeNull()
    const since = await issueRelease(db, server)
    await report(await keyOf(server), since, 'healthy')
    expect(await restored(server)).toBe('moved')
    expect(await moveServer(db, server, READY + 1, 'resume', 'managed')).toBe('moved')
    expect(await wayBack(server)).toBe(since)
    // and it emptied no other server's disk
    const neighbour = await newServer()
    const healthy = await issueRelease(db, neighbour)
    await report(await letIn(neighbour), healthy, 'healthy')
    expect(await wayBack(neighbour)).toBe(healthy)
  })

  it('holds the owner’s hand to the same', async () => {
    const server = await comingBack()
    const byHand = () => attempt(db, `update public.ops_allocations set stage = 'ready_paused', revision = revision + 1 where server_id = $1`, [server])
    const release = await issueRelease(db, server)
    expect(await byHand()).toMatchObject({ ok: false, code: CHECK_VIOLATION, error: expect.stringContaining('before its host said that its newest release is healthy') })
    await report(await keyOf(server), release, 'healthy')
    expect(await byHand()).toMatchObject({ ok: true })
  })
})

describe('migration 0053 itself', () => {
  it('refuses to run before 0051, and changes nothing then', async () => {
    const early = await freshDatabase({ through: '0050_ops_rebuilds.sql' })
    await expect(early.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: NOT_IN_PREREQUISITE_STATE })
    await early.exec('rollback')
    const table = await early.query(`select to_regclass('public.ops_releases') as found`)
    await early.close()
    expect(table.rows).toEqual([{ found: null }])
  }, 60_000)

  it('runs twice, over a journal in use, and keeps every release', async () => {
    const server = await newServer()
    await issueRelease(db, server)
    const before = await db.query(`select * from public.ops_releases order by server_id, sequence`)
    await db.exec(readMigration(MIGRATION))
    expect((await db.query(`select * from public.ops_releases order by server_id, sequence`)).rows).toEqual(before.rows)
    expect(await reserve(server)).toEqual({ verdict: 'reserved', sequence: 2 })
  })
})

describe('migration 0054 itself', () => {
  it('runs twice, over a journal in use, and keeps every release', async () => {
    const server = await newServer()
    const key = await letIn(server)
    await report(key, await issueRelease(db, server), 'healthy')
    await refuse(key, await issueRelease(db, server), 'no_images')
    await putOff(server, await issueRelease(db, server))
    await unheard(server, await issueRelease(db, server), true)
    const before = await db.query(`select * from public.ops_releases order by server_id, sequence`)
    await db.exec(readMigration(REFUSED))
    expect((await db.query(`select * from public.ops_releases order by server_id, sequence`)).rows).toEqual(before.rows)
  })
})

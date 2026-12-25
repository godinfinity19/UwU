import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'
import { digest, issueConsumer, issueGrant, orgOf, record, view, write } from './vault-rows'

/** 0055: the database's own part of a Vault call (`MASTER-PLAN.md` §8, W-318). */

let db: PGlite
let shop: TestUser
let other: TestUser
let org: string
let elsewhere: string
let consumer: string
let grant: string

beforeAll(async () => {
  db = await freshDatabase()
  shop = await createUser(db, 'shop@example.com')
  other = await createUser(db, 'other@example.com')
  org = await orgOf(db, shop)
  elsewhere = await orgOf(db, other)
  consumer = await issueConsumer(db, org)
  grant = await issueGrant(db, org, consumer)
}, 60_000)
afterAll(async () => db.close())

const call = (requestId: string, more: object = {}) => ({ ...record(requestId, grant), ...more })
const stateOf = async (requestId: string) =>
  (await db.query<{ state: string; output: unknown }>('select state, output from public.vault_invocations where request_id = $1', [requestId])).rows[0]

describe('the rights', () => {
  const TABLES = ['vault_consumers', 'vault_grants', 'vault_invocations']
  const DOORS = `select public.vault_view('${'0'.repeat(8)}-0000-0000-0000-000000000000', '${'0'.repeat(8)}-0000-0000-0000-000000000000', 'request-1')`

  it.each(TABLES)('no client reads %s or calls a door', async (table) => {
    for (const as of [(fn: () => Promise<unknown>) => asAnon(db, fn), (fn: () => Promise<unknown>) => asUser(db, shop, fn)]) {
      expect(await as(() => attempt(db, `select * from public.${table}`))).toMatchObject({ ok: false, code: '42501' })
      expect(await as(() => attempt(db, DOORS))).toMatchObject({ ok: false, code: '42501' })
    }
  })

  it.each(TABLES)('the server reads %s and writes it through the doors alone', async (table) => {
    expect(await asServiceRole(db, () => attempt(db, `select * from public.${table}`))).toMatchObject({ ok: true })
    expect(await asServiceRole(db, () => attempt(db, `delete from public.${table}`))).toMatchObject({ ok: false, code: '42501' })
  })
})

describe('the keys between organizations', () => {
  it('another tenant’s grant: hangs from no consumer of ours, and no call draws on it', async () => {
    const theirs = await issueConsumer(db, elsewhere)
    const hung = await attempt(
      db,
      `insert into public.vault_grants (id, org_id, consumer_id, function_id, version, budget_units, expires_at, issued_by)
       values (gen_random_uuid(), $1, $2, 'vault://media/analyze', 1, 1, now() + interval '1 day', gen_random_uuid())`,
      [elsewhere, consumer],
    )
    expect(hung).toMatchObject({ ok: false, code: '23503' })
    const theirGrant = await issueGrant(db, elsewhere, theirs)
    const { revision } = await view(db, org, consumer, 'request-9')
    expect(await write(db, org, consumer, revision, call('request-9', { grant: theirGrant }))).toBe('stale')
    expect(await stateOf('request-9')).toBeUndefined()
  })
})

describe('two writers at one revision', () => {
  it('writes the first, refuses the second as stale, and moves the revision', async () => {
    const { revision } = await view(db, org, consumer, 'request-1')
    expect(await write(db, org, consumer, revision, call('request-1'))).toBe('written')
    expect(await write(db, org, consumer, revision, call('request-2'))).toBe('stale')
    const after = await view(db, org, consumer, 'request-1')
    expect(after.revision).toBe(revision + 1)
    expect(after.existing).toMatchObject({ requestId: 'request-1', state: 'running' })
    expect(after.used).toEqual({ [grant]: 2 })
    expect(await stateOf('request-2')).toBeUndefined()
  })

  it('refuses a reservation whose grant was revoked or ran out since the view, though the revision stands', async () => {
    const own = await issueConsumer(db, org)
    const ran = await issueGrant(db, org, own, { expiresIn: '-1 second' })
    const at = await view(db, org, own, 'request-3')
    expect(await write(db, org, own, at.revision, record('request-3', ran))).toBe('stale')
    const revoked = await issueGrant(db, org, own)
    await db.query('update public.vault_grants set revoked_at = now() where id = $1', [revoked])
    const next = await view(db, org, own, 'request-3')
    expect(await write(db, org, own, next.revision, record('request-3', revoked))).toBe('stale')
  })
})

describe('a call that ended', () => {
  const settle = async (requestId: string, finding: object) => {
    const first = await view(db, org, consumer, requestId)
    await write(db, org, consumer, first.revision, call(requestId))
    const next = await view(db, org, consumer, requestId)
    return write(db, org, consumer, next.revision, call(requestId, { endedAt: Date.now(), ...finding }))
  }
  const change = (requestId: string, set: string) => attempt(db, `update public.vault_invocations set ${set} where request_id = $1`, [requestId])

  it('a released call never changes, whoever writes it', async () => {
    await settle('released-1', { state: 'released', why: 'failed' })
    expect(await change('released-1', `state = 'running', why = null, ended_at = null`)).toMatchObject({ ok: false, code: '23000' })
    expect(await change('released-1', `why = 'bad-output'`)).toMatchObject({ ok: false, code: '23000' })
  })

  it('a settled call only empties its answer, and a forgotten one never changes', async () => {
    await settle('settled-1', { state: 'settled', output: { moments: [] } })
    expect(await change('settled-1', `state = 'released', why = 'failed', output = null`)).toMatchObject({ ok: false, code: '23000' })
    expect(await change('settled-1', `output = '{}'::jsonb`)).toMatchObject({ ok: false, code: '23000' })
    expect(await change('settled-1', `state = 'forgotten', output = null`)).toMatchObject({ ok: true })
    expect(await change('settled-1', `state = 'forgotten'`)).toMatchObject({ ok: false, code: '23000' })
  })

  it('what a call was never changes, and an answer is kept with a settled call alone', async () => {
    const first = await view(db, org, consumer, 'running-1')
    await write(db, org, consumer, first.revision, call('running-1'))
    expect(await change('running-1', 'units = 1')).toMatchObject({ ok: false, code: '23000' })
    expect(await change('running-1', `output = '1'::jsonb`)).toMatchObject({ ok: false, code: '23514' })
    expect(await change('running-1', `state = 'released', why = 'failed'`)).toMatchObject({ ok: false, code: '23514' })
  })
})

describe('the calls that wait for a person', () => {
  it('are each handed out once, and never one of a function that settles by itself', async () => {
    const own = await issueConsumer(db, org)
    const drawn = await issueGrant(db, org, own)
    for (const [requestId, fn] of [['waiting-1', 'vault://media/send'], ['waiting-2', 'vault://media/analyze']] as const) {
      const first = await view(db, org, own, requestId)
      await write(db, org, own, first.revision, { ...record(requestId, drawn), fn })
      const next = await view(db, org, own, requestId)
      await write(db, org, own, next.revision, { ...record(requestId, drawn), fn, state: 'unresolved' })
    }
    const tell = () => db.query<{ request_id: string }>(`select * from public.vault_tell_waiting(array['vault://media/analyze'], 10)`)
    expect((await tell()).rows.map((row) => row.request_id)).toEqual(['waiting-1'])
    expect((await tell()).rows).toEqual([])
  })
})

describe('the doors an operator uses', () => {
  it('revoke a consumer and a grant of that organization alone, and move the revision', async () => {
    const own = await issueConsumer(db, org)
    const drawn = await issueGrant(db, org, own)
    const before = await view(db, org, own, 'request-1')
    const door = async (sql: string, params: unknown[]) => (await db.query<{ answer: string }>(sql, params)).rows[0]?.answer
    expect(await door('select public.vault_grant_revoke($1, $2) as answer', [elsewhere, drawn])).toBe('unknown')
    expect(await door('select public.vault_grant_revoke($1, $2) as answer', [org, drawn])).toBe('revoked')
    expect((await view(db, org, own, 'request-1')).revision).toBe(before.revision + 1)
    expect(await door('select public.vault_consumer_revoke($1, $2) as answer', [elsewhere, own])).toBe('unknown')
    expect(await door('select public.vault_consumer_revoke($1, $2) as answer', [org, own])).toBe('revoked')
    expect(await door(`select public.vault_grant_issue(gen_random_uuid(), $1, $2, 'vault://media/analyze', 1, 5, now() + interval '1 day', gen_random_uuid()) as answer`, [org, own])).toBe('unknown')
    expect((await view(db, org, own, 'request-1')).grants.every((one) => one.revoked)).toBe(true)
    expect(await door(`select public.vault_consumer_issue($1, $2, 'again', 'server', $3, gen_random_uuid()) as answer`, [own, org, digest])).toBe('taken')
  })
})

describe('an account erased (ADR-195)', () => {
  it('takes its organization’s consumers, grants and calls with it', async () => {
    const leaver = await createUser(db, 'gone@example.com')
    const gone = await orgOf(db, leaver)
    const own = await issueConsumer(db, gone)
    const drawn = await issueGrant(db, gone, own)
    const at = await view(db, gone, own, 'request-1')
    await write(db, gone, own, at.revision, record('request-1', drawn))
    await asServiceRole(db, () => db.query('select public.erase_account($1, $2::uuid[])', [leaver.id, [gone]]))
    for (const table of ['vault_consumers', 'vault_grants', 'vault_invocations']) {
      const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where org_id = $1`, [gone])
      expect(rows[0]?.n, table).toBe(0)
    }
  })
})

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * What the product wants of each server Rust Ops manages, the list its runner works from (migration 0036, ADR-191),
 * as Postgres decides it. A desired state is written only under the generation of the server's management authority
 * that its writer saw, so one written before a handoff never drives a command after it. Rust Ops' adapter is held to
 * the same rules by `runtime/ops/tests/desires`, and the door's lock was raced on Postgres with two sessions
 * (`npm run runtime:test:postgres`).
 */

const PERMISSION_DENIED = '42501'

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

/** A server in the journal, at generation 1. */
async function adopted(): Promise<string> {
  const server = await newServer()
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  return server
}

/** The door, called as the tables' owner: the one caller it has until the product's writer comes (W-236). */
async function desire(server: string, seen: number | null, desired: string, org = orgId): Promise<string> {
  const res = await db.query<{ verdict: string }>(`select public.ops_desire($1, $2, $3, $4) as verdict`, [server, org, seen, desired])
  const verdict = res.rows[0]?.verdict
  if (!verdict) throw new Error('ops_desire returned no verdict')
  return verdict
}

const advance = (server: string, seen: number) => ops(() => db.query(`select public.ops_advance($1, $2)`, [server, seen]))

const desiresOf = async (server: string) =>
  (await serve(() => db.query(`select org_id, generation, desired from public.ops_desires where server_id = $1`, [server]))).rows

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'desire@example.com')
  orgId = await orgOf(user)
  // a second organization, so a desired state filed under the wrong one shows
  otherOrgId = await orgOf(await createUser(db, 'other@example.com'))
})

afterAll(async () => {
  await db.close()
})

describe('a desired state', () => {
  it('is written under the generation the caller saw, with the allocation’s own organization', async () => {
    const server = await adopted()
    expect(await desire(server, 1, 'running')).toBe('written')
    expect(await desiresOf(server)).toEqual([{ org_id: orgId, generation: 1, desired: 'running' }])
  })

  it('is stale under a generation that moved, and writes nothing until it is written under the new one', async () => {
    const server = await adopted()
    await advance(server, 1)
    expect(await desire(server, 1, 'ended')).toBe('stale')
    expect(await desiresOf(server)).toEqual([])
    expect(await desire(server, 2, 'ended')).toBe('written')
    expect(await desiresOf(server)).toEqual([{ org_id: orgId, generation: 2, desired: 'ended' }])
  })

  it('is stale under a generation the server has not reached, so it cannot wait here for an authority to come', async () => {
    const server = await adopted()
    expect(await desire(server, 2, 'running')).toBe('stale')
    expect(await desire(server, null, 'running')).toBe('stale')
    expect(await desiresOf(server)).toEqual([])
  })

  it('keeps the generation it was written under once the server’s authority moves on', async () => {
    const server = await adopted()
    await desire(server, 1, 'running')
    await advance(server, 1)
    expect(await desiresOf(server)).toEqual([{ org_id: orgId, generation: 1, desired: 'running' }])
  })

  it('is written over by the next one, never added to', async () => {
    const server = await adopted()
    await desire(server, 1, 'running')
    await advance(server, 1)
    expect(await desire(server, 2, 'ended')).toBe('written')
    expect(await desiresOf(server)).toEqual([{ org_id: orgId, generation: 2, desired: 'ended' }])
  })

  it('is unadopted for a server not in the journal, and for an organization that does not hold the server', async () => {
    const stranger = await newServer()
    expect(await desire(stranger, 1, 'running')).toBe('unadopted')
    const server = await adopted()
    expect(await desire(server, 1, 'running', otherOrgId)).toBe('unadopted')
    expect(await desiresOf(stranger)).toEqual([])
    expect(await desiresOf(server)).toEqual([])
  })

  it('refuses a state it does not know', async () => {
    const server = await adopted()
    expect(await attempt(db, `select public.ops_desire($1, $2, 1, 'paused')`, [server, orgId])).toMatchObject({ ok: false, code: '22023' })
    expect(await attempt(db, `select public.ops_desire($1, $2, 1, null)`, [server, orgId])).toMatchObject({ ok: false, code: '22023' })
    expect(await desiresOf(server)).toEqual([])
  })
})

describe('the desired states the table holds', () => {
  it('are a state it knows under a generation of at least 1, even by its owner’s direct write', async () => {
    const server = await adopted()
    const write = (generation: number, desired: string) =>
      attempt(db, `insert into public.ops_desires (server_id, org_id, generation, desired) values ($1, $2, $3, $4)`, [server, orgId, generation, desired])
    expect(await write(1, 'paused')).toMatchObject({ ok: false, code: '23514' })
    expect(await write(0, 'running')).toMatchObject({ ok: false, code: '23514' })
  })

  it('belong to a server in the journal, under its own organization, and keep it there', async () => {
    const stranger = await newServer()
    const filed = await attempt(db, `insert into public.ops_desires (server_id, org_id, generation, desired) values ($1, $2, 1, 'running')`, [stranger, orgId])
    expect(filed).toMatchObject({ ok: false, code: '23503' })
    const server = await adopted()
    const elsewhere = await attempt(db, `insert into public.ops_desires (server_id, org_id, generation, desired) values ($1, $2, 1, 'running')`, [server, otherOrgId])
    expect(elsewhere).toMatchObject({ ok: false, code: '23503' })
    await desire(server, 1, 'running')
    // a restricting key answers 23001, a missing parent 23503
    expect(await attempt(db, `delete from public.ops_allocations where server_id = $1`, [server])).toMatchObject({ ok: false, code: '23001' })
  })
})

describe('who reaches the desired states', () => {
  it('lets Rust Ops read every one and write none, not even through the door', async () => {
    const server = await adopted()
    await desire(server, 1, 'running')
    const read = await ops(() => db.query(`select generation, desired from public.ops_desires where server_id = $1`, [server]))
    expect(read.rows).toEqual([{ generation: 1, desired: 'running' }])
    expect(await ops(() => attempt(db, `select public.ops_desire($1, $2, 1, 'ended')`, [server, orgId]))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    expect(await ops(() => attempt(db, `update public.ops_desires set desired = 'ended'`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    expect(await ops(() => attempt(db, `delete from public.ops_desires`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
  })

  it('lets the server read them and write none, not even through the door, until its writer comes with a cap', async () => {
    const server = await adopted()
    await desire(server, 1, 'running')
    expect(await desiresOf(server)).toHaveLength(1)
    expect(await serve(() => attempt(db, `select public.ops_desire($1, $2, 1, 'ended')`, [server, orgId]))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    const direct = await serve(() =>
      attempt(db, `insert into public.ops_desires (server_id, org_id, generation, desired) values ($1, $2, 1, 'running')`, [server, orgId]),
    )
    expect(direct).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    expect(await serve(() => attempt(db, `update public.ops_desires set desired = 'ended'`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    expect(await serve(() => attempt(db, `delete from public.ops_desires`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
  })

  it('lets no page or visitor call the door or read a desired state', async () => {
    const server = await adopted()
    for (const as of [<T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      expect(await as(() => attempt(db, `select public.ops_desire($1, $2, 1, 'running')`, [server, orgId]))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      expect(await as(() => attempt(db, `select * from public.ops_desires`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })
})

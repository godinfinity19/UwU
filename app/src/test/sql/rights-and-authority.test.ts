import { randomUUID } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, createUser, freshDatabase } from './harness'
import { moveServer } from './ops-move'
import { reportBehind } from './ops-report'
import { issueConsumer, issueGrant, orgOf, record, view, write } from './vault-rows'

/**
 * What an organization paid for and who runs its server are two things (`NewVisionRust/MASTER-PLAN.md` §1 and §5,
 * ADR-184): a server handed to its customer and taken back ends no right, no install, no Vault grant and no hosting, and
 * a right that ends moves no server.
 */

/** A handover and the return, whole: from the company's hand back to it. */
const THERE_AND_BACK = [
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
] as const

/** Every table that keeps what an organization may use. */
const RIGHTS = ['grant_events', 'product_installs', 'vault_consumers', 'vault_grants', 'vault_invocations'] as const

let db: PGlite
let shops = 0

type Shop = {
  readonly org: string
  readonly server: string
  readonly right: string
  readonly install: string
  readonly consumer: string
  readonly grant: string
}

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)

/** A server the provider took the order of, once. */
async function orderedServer(org: string): Promise<string> {
  const made = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [org]),
  )
  const server = made.rows[0]!.id
  await db.query('select public.ops_adopt($1)', [server])
  await db.query(`select public.ops_desire($1, $2, 1, 'running')`, [server, org])
  const { rows } = await db.query<{ settled: boolean }>(
    `select public.ops_settle(r.intent_id, r.claim_version, 'accepted', '9001') as settled
       from public.ops_reserve($1, 1, 'create', 1, 'ops-a', 120) r`,
    [server],
  )
  if (!rows[0]?.settled) throw new Error(`the order of ${server} was not settled`)
  return server
}

async function call(org: string, consumer: string, grant: string): Promise<string> {
  const requestId = `call-${randomUUID()}`
  const { revision } = await view(db, org, consumer, requestId)
  return write(db, org, consumer, revision, record(requestId, grant))
}

const told = (org: string, right: string, kind: 'granted' | 'revoked') =>
  serve(() =>
    db.query(`insert into public.grant_events (org_id, key, grant_id, kind, body) values ($1, $2, $3, $4, '{"source": "test"}')`, [
      org,
      randomUUID(),
      right,
      kind,
    ]),
  )

/** An organization with a server, a product installed under a grant, and a Vault right of its own, used once. */
async function shop(): Promise<Shop> {
  const org = await orgOf(db, await createUser(db, `rights-${++shops}@example.test`))
  const server = await orderedServer(org)
  const right = `right-${shops}`
  await told(org, right, 'granted')
  const install = randomUUID()
  const { rows } = await serve(() =>
    db.query<{ verdict: string }>(`select public.product_install($1, $2, 0, 'daily-report', $3, 'medium', 3) as verdict`, [install, org, right]),
  )
  if (rows[0]?.verdict !== 'installed') throw new Error(`the product of ${org}: ${rows[0]?.verdict}`)
  const consumer = await issueConsumer(db, org)
  const grant = await issueGrant(db, org, consumer, { budget: 100 })
  const said = await call(org, consumer, grant)
  if (said !== 'written') throw new Error(`the first call of ${org}: ${said}`)
  return { org, server, right, install, consumer, grant }
}

async function rightsOf(org: string): Promise<Record<string, unknown[]>> {
  const kept: Record<string, unknown[]> = {}
  for (const table of RIGHTS) {
    kept[table] = (await db.query(`select to_jsonb(t) as kept from public.${table} t where org_id = $1`, [org])).rows
  }
  return kept
}

/** Where a server stands, as the journal and its customer's row keep it. */
async function standingOf(server: string): Promise<unknown> {
  const { rows } = await db.query(
    `select to_jsonb(a) as held, to_jsonb(s) as shown
       from public.ops_allocations a join public.managed_servers s on s.id = a.server_id
      where a.server_id = $1`,
    [server],
  )
  return rows
}

/** What the product wants of a server, and what its provider was asked for, counted by kind. */
async function hostingOf(server: string): Promise<{ wanted?: string; asked: Record<string, number> }> {
  const { rows: desires } = await db.query<{ desired: string }>('select desired from public.ops_desires where server_id = $1', [server])
  const { rows: intents } = await db.query<{ kind: string; times: number }>(
    'select kind, count(*)::int as times from public.ops_intents where server_id = $1 group by kind',
    [server],
  )
  return { wanted: desires[0]?.desired, asked: Object.fromEntries(intents.map(({ kind, times }) => [kind, times])) }
}

async function move(server: string, [event, to]: (typeof THERE_AND_BACK)[number]): Promise<void> {
  const { rows } = await db.query<{ revision: number }>('select revision from public.ops_allocations where server_id = $1', [server])
  const { revision } = rows[0]!
  await reportBehind(db, server, revision, event, to)
  const verdict = await moveServer(db, server, revision, event, to)
  if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
}

beforeAll(async () => {
  db = await freshDatabase()
}, 60_000)
afterAll(async () => db.close())

describe('a server handed to its customer and taken back', () => {
  it('leaves every right, install and Vault call of its organization as it was at each step, and never cancels the hosting', async () => {
    const { org, server } = await shop()
    const paid = await rightsOf(org)
    expect(Object.values(paid).map((rows) => rows.length)).toEqual(RIGHTS.map(() => 1))
    for (const step of THERE_AND_BACK) {
      await move(server, step)
      expect(await rightsOf(org), step[1]).toEqual(paid)
      expect((await hostingOf(server)).wanted, step[1]).toBe('running')
    }
    expect(await hostingOf(server)).toEqual({ wanted: 'running', asked: { create: 1, reinstall: 1 } })
  })

  it('sells its organization a Vault call at every step, whoever runs the server', async () => {
    const { org, server, consumer, grant } = await shop()
    for (const step of THERE_AND_BACK) {
      await move(server, step)
      expect(await call(org, consumer, grant), step[1]).toBe('written')
    }
  })
})

describe('a right that ends', () => {
  it('moves no server, and asks its provider for nothing', async () => {
    const { org, server, right, install, consumer, grant } = await shop()
    const before = await standingOf(server)
    await serve(() => db.query('select public.product_uninstall($1, $2)', [org, install]))
    await told(org, right, 'revoked')
    await db.query('select public.vault_grant_revoke($1, $2)', [org, grant])
    await db.query('select public.vault_consumer_revoke($1, $2)', [org, consumer])
    expect(await call(org, consumer, grant)).not.toBe('written')
    expect(await standingOf(server)).toEqual(before)
    expect(await hostingOf(server)).toEqual({ wanted: 'running', asked: { create: 1 } })
  })
})

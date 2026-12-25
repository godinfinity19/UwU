import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { doorStore, VaultBusy, VaultUnread, type VaultDoors } from '@/lib/vault-functions/door-store'
import { decideReserve } from '@/lib/vault-functions/ledger'
import { ANALYZE } from '@/test/vault-world'
import { storeContract } from '@/test/vault-store-contract'

import { createUser, freshDatabase } from './harness'
import { databaseDoors } from './vault-doors'
import { issueConsumer, issueGrant, orgOf } from './vault-rows'

/** The Postgres store under the contract the memory store is held to, and what only a store over doors can meet. */

let db: PGlite
let made = 0

beforeAll(async () => {
  db = await freshDatabase()
}, 60_000)
afterAll(async () => db.close())

async function tenant() {
  const org = await orgOf(db, await createUser(db, `vault-${(made += 1)}@example.com`))
  const consumer = await issueConsumer(db, org)
  const grant = await issueGrant(db, org, consumer, { budget: 6, expiresIn: '90 days' })
  return { org, consumer, grant }
}

/** The calls made so far moved into the past, past the trigger that keeps a call as it was. */
async function age(org: string, ms: number): Promise<void> {
  const by = `interval '1 millisecond' * ${Math.round(ms)}`
  await db.exec('alter table public.vault_invocations disable trigger vault_invocations_frozen')
  await db.query(`update public.vault_invocations set expires_at = expires_at - ${by}, ended_at = ended_at - ${by} where org_id = $1`, [org])
  await db.exec('alter table public.vault_invocations enable trigger vault_invocations_frozen')
}

storeContract('postgres', async () => {
  const { org, consumer, grant } = await tenant()
  return {
    store: doorStore(databaseDoors(db)),
    caller: { kind: 'consumer', org, consumer },
    revoke: async () => void (await db.query('select public.vault_grant_revoke($1, $2)', [org, grant])),
    age: (ms) => age(org, ms),
  }
})

describe('a store over doors', () => {
  const reserve = (org: string, consumer: string) => (view: Parameters<typeof decideReserve>[0]) =>
    decideReserve(view, { org, consumer, requestId: 'request-1', fingerprint: 'b'.repeat(64), fn: ANALYZE, lastsMs: 1000 })
  const noWait = async () => undefined

  it('the store saying stale for ever: it gives up after a bounded number of tries, and says so', async () => {
    const { org, consumer } = await tenant()
    let writes = 0
    const doors: VaultDoors = { ...databaseDoors(db), write: async () => ((writes += 1), 'stale') }
    const store = doorStore(doors, { attempts: 4, wait: noWait })
    await expect(store.transact({ org, consumer, requestId: 'request-1' }, reserve(org, consumer))).rejects.toBeInstanceOf(VaultBusy)
    expect(writes).toBe(4)
  })

  it.each([
    ['no consumer', { view: async () => null }],
    ['a view it cannot read', { view: async () => ({ now: 'soon' }) }],
    ['a word it does not know', { write: async () => 'perhaps' }],
  ])('refuses to go on after %s', async (_name, broken) => {
    const { org, consumer } = await tenant()
    const store = doorStore({ ...databaseDoors(db), ...broken }, { wait: noWait })
    await expect(store.transact({ org, consumer, requestId: 'request-1' }, reserve(org, consumer))).rejects.toBeInstanceOf(VaultUnread)
  })
})

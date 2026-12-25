import { z } from 'zod'

import type { Address, Invocation, View } from './ledger'
import type { VaultStore } from './store'

/**
 * ── The store over the database's two doors (0055) ──────────────────────────
 *
 * One door shows a consumer's records, their revision and the database's moment; the other writes one record only while
 * the revision still stands. In between, the ledger's rules decide here. A write refused as `stale` is read and decided
 * again, a bounded number of times with a little chance in the wait.
 */

export type VaultDoors = {
  readonly view: (address: Address) => Promise<unknown>
  readonly write: (address: Address, revision: number, call: Invocation) => Promise<unknown>
}

/** The database could not be read, or answered what this build does not know. */
export class VaultUnread extends Error {}
/** Every try met another write: nothing was written. */
export class VaultBusy extends Error {}

export type DoorStoreOptions = { readonly attempts?: number; readonly wait?: (attempt: number) => Promise<unknown> }

const ATTEMPTS = 6
const WAIT_MS = 15

const backOff = (attempt: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, Math.random() * WAIT_MS * attempt))

const moment = z.number().int()
const ended = { endedAt: moment, resolvedBy: z.string().nullable() }
const kept = {
  requestId: z.string(),
  fingerprint: z.string(),
  grant: z.string(),
  fn: z.string(),
  version: z.number().int(),
  units: z.number().int(),
  expiresAt: moment,
}
const callRecord = z.discriminatedUnion('state', [
  z.object({ ...kept, state: z.enum(['running', 'unresolved']) }),
  z.object({ ...kept, ...ended, state: z.literal('settled'), output: z.unknown() }),
  z.object({ ...kept, ...ended, state: z.literal('released'), why: z.enum(['failed', 'bad-output']) }),
  z.object({ ...kept, ...ended, state: z.literal('forgotten') }),
])
const viewSchema = z.object({
  now: moment,
  revision: z.number().int().positive(),
  grants: z.array(
    z.object({ id: z.string(), fn: z.string(), version: z.number().int(), budgetUnits: z.number(), expiresAt: moment, revoked: z.boolean() }),
  ),
  existing: callRecord.nullable(),
  used: z.record(z.string(), z.number()),
})
const saidSchema = z.enum(['written', 'stale'])

async function look(doors: VaultDoors, address: Address): Promise<{ readonly view: View; readonly revision: number }> {
  const read = viewSchema.safeParse(await doors.view(address))
  if (!read.success) throw new VaultUnread('the ledger of that consumer could not be read')
  const { now, revision, grants, existing, used } = read.data
  const { org, consumer } = address
  const view: View = {
    now,
    grants: grants.map((grant) => ({ ...grant, org, consumer })),
    existing: existing && ({ ...existing, org, consumer } as Invocation),
    used: (grant) => used[grant] ?? 0,
  }
  return { view, revision }
}

export function doorStore(doors: VaultDoors, { attempts = ATTEMPTS, wait = backOff }: DoorStoreOptions = {}): VaultStore {
  return {
    async transact(address, work) {
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        const { view, revision } = await look(doors, address)
        const { write, result } = work(view)
        if (write === undefined) return result
        const said = saidSchema.safeParse(await doors.write(address, revision, write))
        if (!said.success) throw new VaultUnread('the ledger answered a write with what this build does not know')
        if (said.data === 'written') return result
        await wait(attempt)
      }
      throw new VaultBusy('the ledger of that consumer kept moving under this call')
    },
  }
}

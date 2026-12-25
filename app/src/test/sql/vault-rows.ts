import type { PGlite } from '@electric-sql/pglite'

import type { TestUser } from './harness'

/** The rows the Vault suites put into a database, through 0055's own doors. */

export const digest = 'a'.repeat(64)

export async function orgOf(db: PGlite, user: TestUser): Promise<string> {
  const { rows } = await db.query<{ org_id: string }>('select org_id from public.memberships where user_id = $1', [user.id])
  return rows[0]!.org_id
}

export async function issueConsumer(db: PGlite, org: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.query(`select public.vault_consumer_issue($1, $2, 'runtime', 'server', $3, gen_random_uuid())`, [id, org, digest])
  return id
}

export type GrantOf = { readonly fn?: string; readonly budget?: number; readonly expiresIn?: string }

export async function issueGrant(db: PGlite, org: string, consumer: string, of: GrantOf = {}): Promise<string> {
  const id = crypto.randomUUID()
  const { fn = 'vault://media/analyze', budget = 10, expiresIn = '1 day' } = of
  await db.query(`select public.vault_grant_issue($1, $2, $3, $4, 1, $5, now() + $6::interval, gen_random_uuid())`, [id, org, consumer, fn, budget, expiresIn])
  return id
}

export function record(requestId: string, grant: string): Record<string, unknown> {
  const fn = 'vault://media/analyze'
  return { requestId, grant, fn, version: 1, units: 2, fingerprint: digest, state: 'running', expiresAt: Date.now() + 300_000 }
}

export type Seen = {
  readonly now: number
  readonly revision: number
  readonly grants: readonly { readonly id: string; readonly revoked: boolean }[]
  readonly existing: Record<string, unknown> | null
  readonly used: Record<string, number>
}

export async function view(db: PGlite, org: string, consumer: string, requestId: string): Promise<Seen> {
  const { rows } = await db.query<{ seen: Seen }>('select public.vault_view($1, $2, $3) as seen', [org, consumer, requestId])
  return rows[0]!.seen
}

export async function write(db: PGlite, org: string, consumer: string, revision: number, call: object): Promise<string> {
  const { rows } = await db.query<{ said: string }>('select public.vault_write($1, $2, $3, $4::jsonb) as said', [org, consumer, revision, JSON.stringify(call)])
  return rows[0]!.said
}

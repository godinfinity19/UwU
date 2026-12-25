import 'server-only'

import { z } from 'zod'

import { createSupabaseAdminClient } from '@/lib/supabase/admin'

import { doorStore } from './door-store'
import { releasableFunctions, VAULT_FUNCTIONS } from './functions'
import type { Address } from './ledger'
import { resolveInvocation } from './resolve'
import { mintSecret } from './secret'
import { supabaseDoors } from './supabase-doors'

/**
 * ── What a platform administrator does with Vault (`/platform`) ─────────────
 *
 * Reads what stands for one organization, issues and revokes consumers and grants through the doors of 0055, and takes
 * a person's word on a call nobody answered for, through the ledger's own rules. Who may press is decided by the
 * action, never here. `null` is a database that could not be read or written.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const MOST_WAITING = 50

export type GrantStanding = { readonly id: string; readonly fn: string; readonly budgetUnits: number; readonly used: number; readonly expiresAt: number; readonly revoked: boolean }
export type ConsumerStanding = { readonly id: string; readonly name: string; readonly kind: 'server' | 'standalone'; readonly revoked: boolean; readonly grants: readonly GrantStanding[] }
export type OrganizationStanding = { readonly id: string; readonly name: string; readonly consumers: readonly ConsumerStanding[] }
export type WaitingCall = Address & { readonly fn: string; readonly organization: string; readonly since: string }

const consumerRows = z.array(z.object({ id: z.string(), name: z.string(), kind: z.enum(['server', 'standalone']), revoked_at: z.string().nullable() }))
const organizationRows = z.array(z.object({ id: z.string(), name: z.string().nullable() }))
const grantsView = z.object({
  grants: z.array(z.object({ id: z.string(), fn: z.string(), budgetUnits: z.number(), expiresAt: z.number(), revoked: z.boolean() })),
  used: z.record(z.string(), z.number()),
})
const waitingRows = z.array(z.object({ org_id: z.string(), consumer_id: z.string(), request_id: z.string(), function_id: z.string(), expires_at: z.string() }))

/** A read that failed is written to the log with its code alone and answers null. */
async function unless<T>(what: string, doing: () => Promise<T>): Promise<T | null> {
  try {
    return await doing()
  } catch (error) {
    console.warn(`[vault] operator ${what} failed:`, error instanceof Error ? error.message : String(error))
    return null
  }
}

function okay<T extends { error: { code?: string } | null }>(result: T): T {
  if (result.error) throw new Error(result.error.code ?? 'unread')
  return result
}

async function grantsOf(org: string, consumer: string): Promise<readonly GrantStanding[]> {
  const { grants, used } = grantsView.parse(await supabaseDoors.view({ org, consumer, requestId: '' }))
  return grants.map((grant) => ({ ...grant, used: used[grant.id] ?? 0 }))
}

export function standingOf(org: string): Promise<OrganizationStanding | 'unknown-org' | null> {
  return unless('read', async () => {
    const admin = createSupabaseAdminClient()
    // nosemgrep: no-admin-client-query-without-org-filter — the one organization a platform administrator named, by its own id
    const organizations = organizationRows.parse(okay(await admin.from('organizations').select('id, name').eq('id', org)).data)
    const [organization] = organizations
    if (!organization) return 'unknown-org' as const
    const found = okay(await admin.from('vault_consumers').select('id, name, kind, revoked_at').eq('org_id', org).order('issued_at'))
    const consumers = await Promise.all(
      consumerRows.parse(found.data).map(async ({ revoked_at, ...consumer }) => ({
        ...consumer,
        revoked: revoked_at !== null,
        grants: await grantsOf(org, consumer.id),
      })),
    )
    return { id: org, name: organization.name ?? '', consumers }
  })
}

export type NewConsumer = { readonly org: string; readonly name: string; readonly kind: 'server' | 'standalone'; readonly by: string }

/** The new consumer's credential, `<id>.<secret>`, which exists nowhere after this answer; null when not issued. */
export function issueConsumer({ org, name, kind, by }: NewConsumer): Promise<string | null> {
  return unless('issue a consumer', async () => {
    const id = crypto.randomUUID()
    const { secret, digest } = await mintSecret()
    const admin = createSupabaseAdminClient()
    const { data } = okay(await admin.rpc('vault_consumer_issue', { p_consumer: id, p_org: org, p_name: name, p_kind: kind, p_digest: digest, p_by: by }))
    return data === 'issued' ? `${id}.${secret}` : null
  })
}

export type NewGrant = { readonly org: string; readonly consumer: string; readonly fn: string; readonly budget: number; readonly days: number; readonly by: string }

/** `unknown`: no such function, or no such consumer that still stands. */
export function issueGrant({ org, consumer, fn, budget, days, by }: NewGrant, nowMs: number = Date.now()): Promise<'issued' | 'unknown' | null> {
  return unless('give a grant', async () => {
    const found = VAULT_FUNCTIONS.find((one) => one.id === fn && !one.disabled)
    if (!found) return 'unknown' as const
    const admin = createSupabaseAdminClient()
    const { data } = okay(
      await admin.rpc('vault_grant_issue', {
        p_grant: crypto.randomUUID(),
        p_org: org,
        p_consumer: consumer,
        p_function: fn,
        p_version: found.version,
        p_budget: budget,
        p_expires: new Date(nowMs + days * DAY_MS).toISOString(),
        p_by: by,
      }),
    )
    return data === 'issued' ? ('issued' as const) : ('unknown' as const)
  })
}

export function revoke({ org, kind, id }: { readonly org: string; readonly kind: 'consumer' | 'grant'; readonly id: string }): Promise<'revoked' | 'unknown' | null> {
  return unless('revoke', async () => {
    const admin = createSupabaseAdminClient()
    const { data } = okay(
      kind === 'grant'
        ? await admin.rpc('vault_grant_revoke', { p_org: org, p_grant: id })
        : await admin.rpc('vault_consumer_revoke', { p_org: org, p_consumer: id }),
    )
    return data === 'revoked' ? ('revoked' as const) : ('unknown' as const)
  })
}

export function waitingCalls(): Promise<readonly WaitingCall[] | null> {
  return unless('read the waiting calls', async () => {
    const admin = createSupabaseAdminClient()
    // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator sees every organization's waiting calls
    const found = okay(await admin.from('vault_invocations').select('org_id, consumer_id, request_id, function_id, expires_at').eq('state', 'unresolved').order('expires_at').limit(MOST_WAITING))
    const releasable = new Set(releasableFunctions())
    const rows = waitingRows.parse(found.data).filter((row) => !releasable.has(row.function_id))
    if (rows.length === 0) return []
    // nosemgrep: no-admin-client-query-without-org-filter — the organizations the waiting calls belong to, by their own ids
    const named = okay(await admin.from('organizations').select('id, name').in('id', [...new Set(rows.map((row) => row.org_id))]))
    const names = new Map(organizationRows.parse(named.data).map((one) => [one.id, one.name ?? '']))
    return rows.map((row) => ({ org: row.org_id, consumer: row.consumer_id, requestId: row.request_id, fn: row.function_id, organization: names.get(row.org_id) ?? '', since: row.expires_at }))
  })
}

/** A person's word on one call: it ran and is charged, or it did not run. `moved` when it has ended or is not there. */
export function tellCall(address: Address, ran: boolean, by: string): Promise<'written' | 'moved' | null> {
  return unless('tell a call', async () => {
    const deps = { store: doorStore(supabaseDoors), functions: VAULT_FUNCTIONS, executor: { execute: async () => ({ kind: 'unknown' as const }) } }
    const said = await resolveInvocation(deps, address, { kind: ran ? 'ran' : 'not-done' }, by)
    return said.ok ? ('written' as const) : ('moved' as const)
  })
}

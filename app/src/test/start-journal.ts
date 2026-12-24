import { vi } from 'vitest'

import type { PublishFrom, Publish } from '@/lib/publishing/publisher'

import type { FakeDatabase } from './fake-supabase'

/**
 * The company's server behind a connection, as a door that starts work on it meets it (ADR-199): its record, and the
 * journal's two doors for a start's lease (migration 0043), with the fence's switch on. Put it in the test's database
 * before the door is called; `vi.unstubAllEnvs()` turns the switch off again.
 */
export const FENCED_SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13'

export function runOnOurServer(db: FakeDatabase, orgId: string, connectionId: string, verdict: 'open' | 'held' = 'open'): void {
  vi.stubEnv('OPS_START_FENCE', '1')
  db.tables.managed_servers = [{ id: FENCED_SERVER, org_id: orgId, connection_id: connectionId, status: 'ready' }]
  db.functions.ops_start_open = () => ({ data: verdict, error: null })
  db.functions.ops_start_close = () => ({ data: 'closed', error: null })
}

/** The leases the doors took, each by what it was for and how it ended: `null` for one never closed. */
export function leasesTaken(db: FakeDatabase): { readonly kind: unknown; readonly outcome: unknown }[] {
  const said = (fn: string) => db.calls.filter((call) => call.fn === fn).map((call) => call.args as Record<string, unknown>)
  const closed = new Map(said('ops_start_close').map((args) => [args.p_ticket, args.p_outcome]))
  return said('ops_start_open').map((args) => ({ kind: args.p_kind, outcome: closed.get(args.p_ticket) ?? null }))
}

/**
 * The publisher as an automation's step meets it, with each send handed to `send` in place of a platform: `publishFrom`
 * under the real start fence, so a step's lease, and a server held back, are the ones it would meet.
 */
export async function publisherOf(send: (from: PublishFrom, ...sent: Parameters<Publish>) => ReturnType<Publish>): Promise<Pick<typeof import('@/lib/publishing/publisher'), 'publishFrom'>> {
  const { startFenced } = await import('@/lib/ops/start-fence')
  return {
    publishFrom: (from, sends) =>
      startFenced({ orgId: from.orgId, connectionId: from.connectionId, kind: 'publication' }, async () => ({ answer: await sends((...sent) => send(from, ...sent)), known: true })),
  }
}

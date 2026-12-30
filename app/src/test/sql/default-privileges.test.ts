import { describe, expect, it } from 'vitest'

import { freshDatabase } from './harness'

/**
 * Supabase announced on 2026-04-28 (github.com/orgs/supabase/discussions/45329) that a new table in
 * `public` is no longer granted to anon, authenticated and service_role: the default of new projects
 * from 2026-05-30, of existing projects from 2026-10-30. Production still had the old default on
 * 2026-11-12 (read on production, nothing written). So a table a migration makes has to hold under
 * both, and the migration says so itself: the server reads and writes it, no client role writes it.
 */

/**
 * Journals of orders and their authority (0033, ADR-180), the record of grant events (0034, ADR-189), the receipts
 * of the orders passed to a provider (0035, ADR-190) and the ceiling they are counted under (0061, ADR-249), what the product wants of each server (0036, ADR-191), every
 * move of who holds a server (0039, W-220), what the product reported of its handover (0042, ADR-198), which hosts
 * were let in as a server's agent (0047, ADR-206), what an organization installed under a grant (0052, W-222) and what
 * each managed server was given to run (0053, W-221): even the server may not erase them.
 */
const KEPT_FOR_GOOD = [
  'grant_events',
  'ops_agents',
  'ops_allocations',
  'ops_authority_moves',
  'ops_desires',
  'ops_dispatches',
  'ops_intents',
  'ops_limits',
  'ops_releases',
  'ops_reports',
  'product_installs',
  'vault_consumers',
  'vault_grants',
  'vault_invocations',
] as const

/**
 * Rows the server lets go, but only through a door: a start of work leaves `ops_starts` once `ops_start_close` hears it
 * settled (0043, ADR-199).
 */
const LET_GO_THROUGH_DOORS = ['ops_starts'] as const

/**
 * Journals and records the server only reads, written only through their functions, which check a claim, a lease or the journal
 * before they write: Rust Ops' own role writes the journal (0033, W-223), a receipt is added and answered only by the
 * program that orders, through `ops_dispatch_once` and `ops_dispatch_answer`, under limits their owner writes by hand
 * (0035, ADR-190; 0061, ADR-249), a desired state is written only through `ops_desire`, by its owner until the
 * product's writer comes (0036, W-236), a move of who holds a server only through `ops_move`, along the plan's
 * diagram (0039, W-220), a report of the product's part of a handover only through `ops_report`, against the revision
 * its writer read (0042, ADR-198), a start of work on a server only through `ops_start_open` and `ops_start_close`,
 * under the server's allocation (0043, ADR-199), a host let in as its agent only by the token its server was
 * ordered with (0047, ADR-206), an install of a product only through `product_install` and `product_uninstall`,
 * against the version of the installs it was decided from (0052, W-222), and a release only by its number, then by what
 * was signed under it, then by its host's word, or the product's that it was put off (0053, W-221; 0054, W-321), and a
 * Vault consumer, grant or call only through the vault doors, which check the consumer's revision and the right before
 * they write (0055, W-318). A direct write would pass every guard the functions hold.
 */
const WRITTEN_THROUGH_DOORS = [
  'ops_agents',
  'ops_allocations',
  'ops_authority_moves',
  'ops_desires',
  'ops_dispatches',
  'ops_intents',
  'ops_limits',
  'ops_releases',
  'ops_reports',
  'ops_starts',
  'product_installs',
  'vault_consumers',
  'vault_grants',
  'vault_invocations',
] as const

/**
 * Records the server only adds to (0034, ADR-189): a grant event is a fact at the time it was recorded, so a refund
 * is a new event, never an edit, and rights are folded from the record as it was written.
 */
const APPENDED_ONLY = ['grant_events'] as const

const PUBLIC_TABLES = `select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`

async function tablesWhere(condition: string, defaults: 'today' | 'announced'): Promise<string[]> {
  const db = await freshDatabase({ defaults })
  const { rows } = await db.query<{ relname: string }>(`select relname from (${PUBLIC_TABLES}) t where ${condition} order by 1`)
  await db.close()
  return rows.map((row) => row.relname)
}

describe('every public table is the server’s to write and no client’s, whichever default the project has', () => {
  it('no client role may write any public table under the default production has today', async () => {
    const clientWrites = `has_table_privilege('anon', t.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
      or has_table_privilege('authenticated', t.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
      or has_any_column_privilege('anon', t.oid, 'INSERT,UPDATE')
      or has_any_column_privilege('authenticated', t.oid, 'INSERT,UPDATE')`
    expect(await tablesWhere(clientWrites, 'today')).toEqual([])
  }, 60_000)

  it('the server reads and writes every public table under the default Supabase announced, but the journals and the records', async () => {
    const serverShort = `not (has_table_privilege('service_role', t.oid, 'SELECT') and has_table_privilege('service_role', t.oid, 'INSERT')
      and has_table_privilege('service_role', t.oid, 'UPDATE'))`
    expect(await tablesWhere(serverShort, 'announced')).toEqual([...WRITTEN_THROUGH_DOORS, ...APPENDED_ONLY].sort())
  }, 60_000)

  it('the server only reads and adds to the records it keeps as they were written, whichever default', async () => {
    for (const defaults of ['today', 'announced'] as const) {
      const appendOnly = `has_table_privilege('service_role', t.oid, 'SELECT') and has_table_privilege('service_role', t.oid, 'INSERT')
        and not has_table_privilege('service_role', t.oid, 'UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege('service_role', t.oid, 'UPDATE')`
      expect(await tablesWhere(appendOnly, defaults), defaults).toEqual([...APPENDED_ONLY].sort())
    }
  }, 120_000)

  it('the server only reads the journals Rust Ops writes through their doors, whichever default', async () => {
    for (const defaults of ['today', 'announced'] as const) {
      const readOnly = `has_table_privilege('service_role', t.oid, 'SELECT')
        and not has_table_privilege('service_role', t.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege('service_role', t.oid, 'INSERT,UPDATE')`
      expect(await tablesWhere(readOnly, defaults), defaults).toEqual([...WRITTEN_THROUGH_DOORS].sort())
    }
  }, 120_000)

  it('the server deletes from every public table but the journals it keeps for good and the starts, whichever default', async () => {
    for (const defaults of ['today', 'announced'] as const) {
      const withoutDelete = `not has_table_privilege('service_role', t.oid, 'DELETE')`
      expect(await tablesWhere(withoutDelete, defaults), defaults).toEqual([...KEPT_FOR_GOOD, ...LET_GO_THROUGH_DOORS].sort())
    }
  }, 120_000)
})

import type { PGlite } from '@electric-sql/pglite'

/**
 * The product's report each move that stands on one needs, by its event and the stage it leads to (migration 0042,
 * ADR-198): its intake frozen for the freeze, a drain that left nothing unknown with its export verified for the seal,
 * one unknown effect for a review. A resume into `draining` from a review stands on none.
 */
const FACT_BEHIND: ReadonlyMap<string, readonly [fact: string, unknown: number | null, exported: string | null]> = new Map([
  ['intake_frozen draining', ['intake_frozen', null, null]],
  ['drained sealed', ['drained', 0, 'verified']],
  ['drained needs_review_draining', ['drained', 1, 'verified']],
] as const)

/**
 * Writes, as the tables' owner, the fact the product reports before a server moves on `event` to `to` from
 * `revision`, when the move stands on one: the door's one caller until the product's own steps are granted it.
 * Nothing for any other move.
 */
export async function reportBehind(db: PGlite, server: string, revision: number, event: string, to: string): Promise<void> {
  const behind = FACT_BEHIND.get(`${event} ${to}`)
  if (!behind) return
  const [fact, unknown, exported] = behind
  const res = await db.query<{ verdict: string }>(
    `select public.ops_report(a.server_id, a.org_id, $2, $3, $4, $5) as verdict
       from public.ops_allocations a where a.server_id = $1`,
    [server, revision, fact, unknown, exported],
  )
  const verdict = res.rows[0]?.verdict
  if (verdict !== 'written') throw new Error(`${fact} at revision ${revision}: ${verdict}`)
}

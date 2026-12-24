import type { PGlite } from '@electric-sql/pglite'

/** The owner's four events; going on from a failed step is an operator's, and from a drain Rust Ops' (0051, ADR-221). */
const OWNERS: ReadonlySet<string | null> = new Set(['request_handover', 'cancel', 'approve_restore', 'resume'])
const isAPersons = (event: string | null, to: string | null): boolean =>
  OWNERS.has(event) || (event === 'resume_from_review' && to !== 'draining')

/** Nobody's id: who asked or looked, where a test does not ask. */
export const SOMEONE = '00000000-0000-4000-8000-000000000001'

/**
 * Moves a server in the name of whoever the move is (migration 0051): Rust Ops' own through its door and as its role, a
 * person's as their doors make it once they have judged who asks, which `ops-asks.test.ts` holds. Answers the door's
 * word.
 */
export async function moveServer(db: PGlite, server: string, seen: number | null, event: string | null, to: string | null): Promise<string> {
  const answer = async (sql: string, params: unknown[]): Promise<string> => {
    const verdict = (await db.query<{ verdict: string }>(sql, params)).rows[0]?.verdict
    if (!verdict) throw new Error(`${event} to ${to}: the door returned no verdict`)
    return verdict
  }
  if (isAPersons(event, to)) {
    return answer(`select public.ops_move_by($1, $2, $3, $4, $5) as verdict`, [server, seen, event, to, SOMEONE])
  }
  await db.exec('set role uwu_ops')
  try {
    return await answer(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, seen, event, to])
  } finally {
    await db.exec('reset role')
  }
}

import { randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'

/**
 * The product's report each move that stands on one needs, by its event and the stage it leads to (migration 0042,
 * ADR-198): its intake frozen for the freeze, a drain that left nothing unknown with its export verified for the seal,
 * one unknown effect for a review, and a person's word for the drain to go on after it (migration 0045, ADR-201).
 */
const FACT_BEHIND: ReadonlyMap<string, readonly [fact: string, unknown: number | null, exported: string | null]> = new Map([
  ['intake_frozen draining', ['intake_frozen', null, null]],
  ['drained sealed', ['drained', 0, 'verified']],
  ['drained needs_review_draining', ['drained', 1, 'verified']],
] as const)

/**
 * The reinstall a rebuild stands on (migration 0048, ADR-209): reserved under the server's generation, and taken by the
 * provider. Answers the intent.
 */
export async function reinstall(db: PGlite, server: string): Promise<number> {
  const reserved = await db.query<{ verdict: string; intent_id: number; claim_version: number }>(
    `select r.* from public.ops_allocations a,
       lateral (select coalesce(max(i.attempt), 0) + 1 as next from public.ops_intents i
                 where i.server_id = a.server_id and i.generation = a.generation and i.kind = 'reinstall') t,
       lateral public.ops_reserve(a.server_id, a.generation, 'reinstall', t.next, 'ops-a', 120) r
      where a.server_id = $1`,
    [server],
  )
  const intent = reserved.rows[0]
  if (intent?.verdict !== 'reserved') throw new Error(`the reinstall of ${server}: ${intent?.verdict}`)
  await db.query(`select public.ops_settle($1, $2, 'accepted', '9002')`, [intent.intent_id, intent.claim_version])
  return intent.intent_id
}

/** What the journal has seen of the host a server's present generation waits for (migration 0050, ADR-220). */
export async function hostSeen(db: PGlite, server: string): Promise<string | undefined> {
  return (await db.query<{ seen: string }>(`select public.ops_host_seen($1) as seen`, [server])).rows[0]?.seen
}

/**
 * The host of a server that was rebuilt (ADR-220): an admission is opened under the server's generation, as its
 * reinstall carries it, and the host brings the token with a key of its own. Answers what the door said of it.
 */
export async function bootHost(db: PGlite, server: string): Promise<string | undefined> {
  const opened = await db.query<{ verdict: string; token: string | null }>(
    `select o.* from public.ops_allocations a, lateral public.ops_agent_open(a.server_id, a.generation, 60) o where a.server_id = $1`,
    [server],
  )
  const { verdict, token } = opened.rows[0] ?? {}
  if (!token) throw new Error(`the admission of ${server}: ${verdict}`)
  const key = randomBytes(32).toString('hex')
  return (await db.query<{ verdict: string }>(`select verdict from public.ops_agent_enroll($1, $2, $3)`, [server, token, key])).rows[0]?.verdict
}

/** What the new host must have been seen doing for each move that stands on it (migration 0050). */
const SEEN_BEHIND: ReadonlyMap<string, string> = new Map([
  ['reinstall_verified', 'heard'],
  ['restored', 'let_in'],
])

/** Nobody's id: who looked, where a test does not ask. */
const SOMEONE = '00000000-0000-4000-8000-000000000001'

/**
 * Writes, as the tables' owner, what a server's move on `event` to `to` from `revision` stands on: the fact the product
 * reports, the reinstall its provider took, or the host that reinstall installed. Nothing for any other move.
 */
export async function reportBehind(db: PGlite, server: string, revision: number, event: string, to: string): Promise<void> {
  if (event === 'reinstall_submitted') {
    await reinstall(db, server)
    return
  }
  const seen = SEEN_BEHIND.get(event)
  if (seen) {
    if ((await hostSeen(db, server)) !== seen) await bootHost(db, server)
    return
  }
  if (event === 'resume_from_review' && to === 'draining') {
    const res = await db.query<{ verdict: string }>(
      `select public.ops_review(a.server_id, a.org_id, $2, $3, '{}') as verdict from public.ops_allocations a where a.server_id = $1`,
      [server, revision, SOMEONE],
    )
    return written('reviewed', revision, res.rows[0]?.verdict)
  }
  const behind = FACT_BEHIND.get(`${event} ${to}`)
  if (!behind) return
  const [fact, unknown, exported] = behind
  const res = await db.query<{ verdict: string }>(
    `select public.ops_report(a.server_id, a.org_id, $2, $3, $4, $5) as verdict
       from public.ops_allocations a where a.server_id = $1`,
    [server, revision, fact, unknown, exported],
  )
  written(fact, revision, res.rows[0]?.verdict)
}

function written(fact: string, revision: number, verdict: string | undefined): void {
  if (verdict !== 'written') throw new Error(`${fact} at revision ${revision}: ${verdict}`)
}

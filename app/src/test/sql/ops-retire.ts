import type { PGlite } from '@electric-sql/pglite'

type Authority = { revision: number; generation: number }

/** The diagram's one way to a new generation that leaves the server the company's: asked for, then cancelled. */
const ASKED_AND_CANCELLED = [
  ['request_handover', 'handover_requested'],
  ['cancel', 'managed'],
] as const

/**
 * Retires a server's generation as the diagram does while the server stays the company's (migration 0039, W-256): a
 * handover asked for, then cancelled before intake freezes, through Rust Ops' one door and as its own role. The server
 * is managed again, under the generation this answers. Rust Ops' tests retire one the same way
 * (`runtime/ops/tests/retire`).
 */
export async function retire(db: PGlite, server: string): Promise<number> {
  const read = async (): Promise<Authority | undefined> =>
    (await db.query<Authority>(`select revision, generation from public.ops_allocations where server_id = $1`, [server])).rows[0]
  await db.exec('set role uwu_ops')
  try {
    const before = await read()
    if (!before) throw new Error(`${server} is not in the journal`)
    for (const [index, [event, to]] of ASKED_AND_CANCELLED.entries()) {
      const seen = before.revision + index
      const res = await db.query<{ verdict: string }>(`select public.ops_move($1, $2, $3, $4) as verdict`, [server, seen, event, to])
      const verdict = res.rows[0]?.verdict
      if (verdict !== 'moved') throw new Error(`${event} from revision ${seen}: ${verdict}`)
    }
    const after = await read()
    if (!after) throw new Error(`${server} left the journal`)
    return after.generation
  } finally {
    await db.exec('reset role')
  }
}

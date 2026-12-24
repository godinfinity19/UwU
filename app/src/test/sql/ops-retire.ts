import type { PGlite } from '@electric-sql/pglite'

import { moveServer } from './ops-move'

type Authority = { revision: number; generation: number }

/** The diagram's one way to a new generation that leaves the server the company's: asked for, then cancelled. */
const ASKED_AND_CANCELLED = [
  ['request_handover', 'handover_requested'],
  ['cancel', 'managed'],
] as const

/**
 * Retires a server's generation as the diagram does while the server stays the company's (migration 0039, W-256): a
 * handover its owner asks for, then calls off before intake freezes. The server is managed again, under the generation
 * this answers. Rust Ops' tests retire one the same way (`runtime/ops/tests/retire`).
 */
export async function retire(db: PGlite, server: string): Promise<number> {
  const read = async (): Promise<Authority> => {
    const found = (await db.query<Authority>(`select revision, generation from public.ops_allocations where server_id = $1`, [server])).rows[0]
    if (!found) throw new Error(`${server} is not in the journal`)
    return found
  }
  const { revision } = await read()
  for (const [index, [event, to]] of ASKED_AND_CANCELLED.entries()) {
    const verdict = await moveServer(db, server, revision + index, event, to)
    if (verdict !== 'moved') throw new Error(`${event} from revision ${revision + index}: ${verdict}`)
  }
  return (await read()).generation
}

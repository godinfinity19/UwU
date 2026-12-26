import { createHash, randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'

/** One release's three parts as Rust Ops keeps them: canonical lines, the signature in hex and the artifact. */
export type Written = { readonly manifest: string; readonly signature: string; readonly artifact: string }

const ARTIFACT = `uwu-stack 1\nengine n8n docker.io/n8nio/n8n@sha256:${'4a'.repeat(32)}\n`

/** A manifest as Rust Ops spells it (`runtime/agent/src/release.rs`). The database checks what it says, not who signed it. */
export function release(server: string, generation: number, sequence: number, artifact = ARTIFACT): Written {
  const lines = [
    'uwu-release 1',
    `release 2026.12.24-${sequence}`,
    `target ${server}`,
    `generation ${generation}`,
    `sequence ${sequence}`,
    'expires 1766303600000',
    `digest ${createHash('sha256').update(artifact).digest('hex')}`,
    `size ${artifact.length}`,
    'agent 0.1.0 -',
    'rollback -',
    'install engine',
    'restart engine',
    '',
  ]
  return { manifest: lines.join('\n'), signature: randomBytes(64).toString('hex'), artifact }
}

/**
 * As the tables' owner: the next release of a server's present generation, reserved and kept, over its customer's work
 * where its operator said so (0054). Answers its number.
 */
export async function issueRelease(db: PGlite, server: string, { overWork = false }: { overWork?: boolean } = {}): Promise<number> {
  const reserved = await db.query<{ verdict: string; sequence: number; generation: number }>(
    `select r.verdict, r.sequence, a.generation from public.ops_allocations a, lateral public.ops_release_reserve(a.server_id, a.generation) r where a.server_id = $1`,
    [server],
  )
  const { verdict, sequence, generation } = reserved.rows[0] ?? {}
  if (verdict !== 'reserved' || !sequence || !generation) throw new Error(`a release of ${server}: ${verdict}`)
  const { manifest, signature, artifact } = release(server, generation, sequence)
  const keep = overWork ? 'ops_release_keep_over_work' : 'ops_release_keep'
  const kept = await db.query<{ verdict: string }>(`select public.${keep}($1, $2, $3, $4, $5, $6) as verdict`, [
    server,
    generation,
    sequence,
    manifest,
    signature,
    artifact,
  ])
  if (kept.rows[0]?.verdict !== 'kept') throw new Error(`release ${sequence} of ${server}: ${kept.rows[0]?.verdict}`)
  return sequence
}

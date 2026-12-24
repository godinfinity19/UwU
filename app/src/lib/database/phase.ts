/**
 * ── Which database the product talks to, while it runs ──
 *
 * `DATABASE_PHASE`, a Worker secret so that no deploy overwrites it: `supabase` (also when absent or empty), `moving`
 * (the data is being copied: nothing is written anywhere) and `own`. A word that cannot be read waits as `moving`
 * does: choosing a database on a typo, after the move, would split the writes between two.
 *
 * Framework-free: the Worker's entry and the app both read it.
 */

export type DatabasePhase = 'supabase' | 'moving' | 'own'

/** What is told of a word that cannot be read. The word is not repeated: a secret may have been pasted there. */
export const UNREADABLE_PHASE =
  '[database] DATABASE_PHASE holds a word this build does not know, so the product waits as in "moving"'

const PHASES: ReadonlySet<string> = new Set<DatabasePhase>(['supabase', 'moving', 'own'])

const isPhase = (word: string): word is DatabasePhase => PHASES.has(word)

export function readPhase(word: string | undefined, tell?: (line: string) => void): DatabasePhase {
  const said = word?.trim() ?? ''
  if (said === '') return 'supabase'
  if (isPhase(said)) return said
  tell?.(UNREADABLE_PHASE)
  return 'moving'
}

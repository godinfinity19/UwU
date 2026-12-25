/**
 * ── Which database the product talks to, while it runs ──
 *
 * `DATABASE_PHASE`, a Worker secret so that no deploy overwrites it, in the order of the move: `supabase` (also when
 * absent or empty), `moving` (the data is being copied: nothing is written anywhere), `settling` (our own database
 * answers and people may sign in and look, so it can be checked while the way back still loses nothing) and `own`. A
 * word that cannot be read waits as `moving` does: choosing a database on a typo, after the move, would split the
 * writes between two.
 *
 * Framework-free: the Worker's entry and the app both read it.
 */

export type DatabasePhase = 'supabase' | 'moving' | 'settling' | 'own'

/** What is told of a word that cannot be read. The word is not repeated: a secret may have been pasted there. */
export const UNREADABLE_PHASE =
  '[database] DATABASE_PHASE holds a word this build does not know, so the product waits as in "moving"'

const PHASES: ReadonlySet<string> = new Set<DatabasePhase>(['supabase', 'moving', 'settling', 'own'])

const isPhase = (word: string): word is DatabasePhase => PHASES.has(word)

/** Whether our own database is the one that answers the product. */
export const isAtHome = (phase: DatabasePhase): boolean => phase === 'settling' || phase === 'own'

/** Whether what runs with nobody present waits: the Worker's minute and its queue. */
export const isClockHeld = (phase: DatabasePhase): boolean => phase === 'moving' || phase === 'settling'

export function readPhase(word: string | undefined, tell?: (line: string) => void): DatabasePhase {
  const said = word?.trim() ?? ''
  if (said === '') return 'supabase'
  if (isPhase(said)) return said
  tell?.(UNREADABLE_PHASE)
  return 'moving'
}

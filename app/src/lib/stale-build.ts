import { unstable_isUnrecognizedActionError } from 'next/navigation'

/**
 * Whether an error means this tab is running an earlier build than the server
 * (ISSUES `INF-8`). Every deploy renames the server actions — two builds of the
 * same code share none of their action ids — and replaces the chunks, so a page
 * left open across a deploy fails on its next action or lazy chunk. Only a
 * reload fixes that: `reset()` re-renders the same old code.
 */
export function isFromEarlierBuild(error: unknown): boolean {
  if (unstable_isUnrecognizedActionError(error)) return true
  return error instanceof Error && (error.name === 'ChunkLoadError' || /Loading (CSS )?chunk \S+ failed/i.test(error.message))
}

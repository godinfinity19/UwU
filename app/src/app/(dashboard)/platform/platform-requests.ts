import { reportTrouble } from '@/lib/observability/client'

/** A request of one of the platform's cards that never answered: the network, or a page from an earlier build. */
export type Unanswered = { readonly kind: 'unanswered' }

/**
 * A request of an erasure's card, or of a server's that waits, answered by the server or by nobody. One that never answered is told
 * to the error tracker and comes back `unanswered`, for the card to say so in its own words: thrown, it would reach the
 * page's error boundary, whose words say nothing was changed, and an erasure that got no answer may have run in part or
 * in full, as a person's word may have been written down. The server is sent no earlier answer: its actions read only what was asked.
 */
export function orUnanswered<A, I = FormData>(
  send: (state: null, input: I) => Promise<A>,
  step: 'plan' | 'erase' | 'review' | 'stop' | 'vault',
): (state: unknown, input: I) => Promise<A | Unanswered> {
  return async (_state, input) => {
    try {
      return await send(null, input)
    } catch (error) {
      reportTrouble('platform.unanswered', error, { step })
      return { kind: 'unanswered' }
    }
  }
}

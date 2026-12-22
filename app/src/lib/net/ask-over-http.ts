import type { Failure, Found } from '@/lib/action-result'

/** What came back is not an answer: a gateway's error, a page, a body cut off, or a value of another shape. */
export class NoAnswerError extends Error {
  override name = 'NoAnswerError'
}

/**
 * A page asking its own server over HTTP, client-safe (ADR-169). Next sends a page's server actions one at a time and
 * none can be given up, so whatever a page reads, or asks again and again, goes to a route through here and holds
 * nothing else of the page (ISSUES §3). The route answers what its server function answers, as JSON: this hands that
 * back, a refusal included, and throws when no answer came (the network, a signal that gave the request up, a body
 * that is not an answer). `isValue` says what a value must hold before the page may read it.
 */
export async function askOverHttp<T>(
  fetcher: typeof fetch,
  address: string,
  init: RequestInit,
  isValue: (value: unknown) => value is T,
): Promise<Found<T> | Failure> {
  const response = await fetcher(address, { ...init, cache: 'no-store', headers: { accept: 'application/json' } })
  if (!response.ok) throw new NoAnswerError(`The page's own server answered HTTP ${response.status}.`)
  const body: unknown = await response.json().catch(() => null)
  if (!isAnswer(body, isValue)) throw new NoAnswerError("The page's own server answered something that is not an answer.")
  return body
}

function isAnswer<T>(body: unknown, isValue: (value: unknown) => value is T): body is Found<T> | Failure {
  if (typeof body !== 'object' || body === null) return false
  const answer = body as { ok?: unknown; key?: unknown; value?: unknown }
  return answer.ok === true ? isValue(answer.value) : answer.ok === false && typeof answer.key === 'string'
}

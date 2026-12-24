/**
 * Work that may go unanswered, given up on after a time. `send` is handed a signal that fires then, for a request that
 * should be cancelled with it; one that does not take the signal is left to end by itself and its answer is dropped.
 */
export async function within<T>(ms: number, send: (limit: AbortSignal) => Promise<T>): Promise<T> {
  const limit = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const overdue = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const gaveUp = new GaveUp(ms)
      reject(gaveUp)
      limit.abort(gaveUp)
    }, ms)
  })
  try {
    return await Promise.race([send(limit.signal), overdue])
  } finally {
    clearTimeout(timer)
  }
}

/** No answer in the time given. Named as an abort is, the one failure no layer asks again after (postgrest-js, `resilientFetch`). */
export class GaveUp extends Error {
  override readonly name = 'AbortError'

  constructor(ms: number) {
    super(`no answer in ${ms / 1000} s`)
  }
}

/**
 * A yes or no that costs something to learn, asked at most once in 15 seconds. While a new question is
 * out, others get the last answer; with none yet they ask too, so two who ask at once are never told a
 * no that nobody found.
 */

const KEPT_FOR_MS = 15_000

export function keptAnswer(ask: () => Promise<boolean>): (nowMs?: number) => Promise<boolean> {
  let kept: { readonly atMs: number; readonly answers: boolean } | null = null
  let isAsking = false
  return async (nowMs = Date.now()) => {
    if (kept && (nowMs - kept.atMs < KEPT_FOR_MS || isAsking)) return kept.answers
    isAsking = true
    const answers = await ask()
    isAsking = false
    kept = { atMs: nowMs, answers }
    return answers
  }
}

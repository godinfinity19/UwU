import 'server-only'

import { remoteLimiter } from '@/lib/edge/remote'
import { UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter'

/**
 * ── Whether the Worker's edge door answers our server, for `/api/health` ──
 *
 * The shared limits and the live updates go through `/api/edge` on the public address. A protection
 * that stops our server there would be silent: each limit falls back to one process. So the door is
 * asked one harmless question, a count under a key nobody else counts under. Any answer of the door
 * counts, a no included; why there was none goes to the log.
 */

const KEPT_FOR_MS = 15_000
const KEY = 'health:edge-door'

let kept: { readonly atMs: number; readonly answers: boolean } | null = null
/** A burst of askers sends one question; the rest are told what was said last. */
let isAsking = false

async function ask(): Promise<boolean> {
  try {
    // the widest of the shared limiters; it waits as long as every use of the door does
    await remoteLimiter(UPLOAD_LIMITER).limit({ key: KEY })
    return true
  } catch (error) {
    console.warn(`[health] the edge door did not answer: ${error instanceof Error ? error.message : 'unknown error'}`)
    return false
  }
}

export async function edgeAnswers(nowMs: number = Date.now()): Promise<boolean> {
  if (kept && (nowMs - kept.atMs < KEPT_FOR_MS || isAsking)) return kept.answers
  if (isAsking) return false
  isAsking = true
  const answers = await ask()
  isAsking = false
  kept = { atMs: nowMs, answers }
  return answers
}

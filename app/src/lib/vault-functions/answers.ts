import type { Answer } from './invoke'

/**
 * ── What the door says, for every answer there is (`door.json`) ─────────────
 *
 * One table from an answer to its status. The body holds the answer and nothing else: no internal word and no
 * provider's name. A runtime reads `why`; the status is for everything between.
 */

type Why = Extract<Answer, { ok: false }>['why']
/** What the door says before a call is ever looked at. */
export type DoorWhy = Why | 'length' | 'too-large' | 'too-many' | 'unavailable'

export const STATUS: Record<DoorWhy, number> = {
  malformed: 400,
  'not-a-consumer': 401,
  quota: 402,
  'no-right': 403,
  revoked: 403,
  expired: 403,
  disabled: 403,
  'unknown-function': 404,
  conflict: 409,
  'in-progress': 409,
  unresolved: 409,
  forgotten: 410,
  length: 411,
  'too-large': 413,
  'bad-input': 422,
  'too-many': 429,
  failed: 502,
  'bad-output': 502,
  unavailable: 503,
}

const NOT_KEPT = { 'cache-control': 'no-store' } as const

export const refusal = (why: DoorWhy): Response => Response.json({ ok: false, why }, { status: STATUS[why], headers: NOT_KEPT })

export const reply = (answer: Answer): Response =>
  answer.ok ? Response.json(answer, { headers: NOT_KEPT }) : refusal(answer.why)

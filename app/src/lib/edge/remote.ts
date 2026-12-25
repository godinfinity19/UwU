import 'server-only'

import { z } from 'zod'

import type { SharedLimiter, SharedLimiterName } from '@/lib/guardrails/edge-limiter'
import type { OrganisationRoom } from '@/lib/live/rooms'
import type { AiRunner } from '@/lib/transcription/workers-ai'

import { askWorker } from './ask'
import type { EdgeAsk } from './contract'

/**
 * What only Cloudflare holds, as our own server uses it: each in the shape its binding has on the
 * Worker, so who uses it knows no difference. `roomOf`, `sharedLimiter` and the recogniser choose
 * these where the app runs on our server, and nobody else asks where it runs.
 */

/** A write waits this long at most for the telling that follows it, and a sign-in for its count. */
const ANSWERS_MS = 2_000
/** The workflow's node that waits for a sound's words gives up after as long (`engine-model/words.ts`). */
const HEARS_MS = 5 * 60_000

const heardBy = z.object({ heard: z.number() })
const place = z.object({ allowed: z.boolean() })
const success = z.object({ success: z.boolean() })

async function answerTo<T>(ask: EdgeAsk, shape: z.ZodType<T>): Promise<T> {
  return shape.parse(await (await askWorker(ask, ANSWERS_MS)).json())
}

export function remoteRoom(org: string): OrganisationRoom {
  return {
    publish: async (event) => (await answerTo({ operation: 'publish', org, event }, heardBy)).heard,
    countAllowance: async (name, policy, units) =>
      (await answerTo({ operation: 'count', org, name, policy, units }, place)).allowed,
  }
}

export function remoteLimiter(limiter: SharedLimiterName): SharedLimiter {
  return { limit: ({ key }) => answerTo({ operation: 'limit', limiter, key }, success) }
}

/** Which model hears, and that its answer comes raw, is the door's to know: only the sound is sent. */
export const remoteEar: AiRunner = {
  run: (_model, { audio }) => askWorker({ operation: 'hear', audio: String(audio) }, HEARS_MS),
}

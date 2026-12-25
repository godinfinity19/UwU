import 'server-only'

import { z } from 'zod'

import { SOUND_MAX_BYTES } from '@/lib/engine-model/answer'
import { SHARED_LIMITERS } from '@/lib/guardrails/edge-limiter'
import { LIVE_TOPICS } from '@/lib/live/protocol'

/**
 * The four asks our own server may make of the Worker, and nothing beside them: an organisation's room
 * told that something changed, or asked to count; one of the shared limiters asked; a sound heard. Each
 * member is bounded, so a mistake on our side cannot grow into a large one there.
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
/** A sound of the most bytes the model's gateway takes, as base64 writes it. */
const SOUND_MAX_LETTERS = 4 * Math.ceil(SOUND_MAX_BYTES / 3)

/** The largest ask, a sound, with room for the words around it. */
export const EDGE_ASK_MAX_BYTES = SOUND_MAX_LETTERS + 1024

// any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
const org = z.guid()
const policy = z.strictObject({
  limit: z.int().min(1).max(1_000_000),
  windowMs: z.int().min(1).max(WEEK_MS),
})

export const edgeAsk = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('publish'),
    org,
    event: z.strictObject({ topic: z.enum(LIVE_TOPICS), at: z.iso.datetime() }),
  }),
  z.strictObject({
    operation: z.literal('count'),
    org,
    name: z.string().min(1).max(200),
    policy,
    units: z.int().min(1).max(1_000_000),
  }),
  z.strictObject({
    operation: z.literal('limit'),
    limiter: z.enum(SHARED_LIMITERS),
    key: z.string().min(1).max(1_000),
  }),
  z.strictObject({
    operation: z.literal('hear'),
    audio: z.string().min(1).max(SOUND_MAX_LETTERS),
  }),
])

export type EdgeAsk = z.infer<typeof edgeAsk>

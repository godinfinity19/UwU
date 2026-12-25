import 'server-only'

import { getEncryptionKey } from '@/lib/env'
import { sharedLimiter } from '@/lib/guardrails/edge-limiter'
import { sameText } from '@/lib/live/compare'
import { roomOf } from '@/lib/live/rooms'
import { readCappedBytes } from '@/lib/net/capped-body'
import { shut } from '@/lib/ops/door'
import { parseBody } from '@/lib/ops/json-body'
import { keptNoteKey, readNote } from '@/lib/origin/note'
import { servedBy } from '@/lib/served-by'
import { aiBinding, askRaw } from '@/lib/transcription/workers-ai'

import { edgeAsk, EDGE_ASK_MAX_BYTES, type EdgeAsk } from './contract'
import { digestOf, EDGE_BOUND, EDGE_NOTE_HEADER, EDGE_STATUS_HEADER } from './names'

/**
 * The Worker's half of the edge door (`app/api/edge/route.ts`): the one address where our own server
 * uses what only Cloudflare holds. A caller without our note is told nothing and its body is not read.
 *
 * What a note taken on its way could do: it opens this door again for one minute, for the same ask to
 * the letter. Pages would read their state once more, a count would grow by the same units, a sound
 * would be heard and paid for again. It travels inside TLS between our server and Cloudflare alone,
 * and nothing it repeats shows or changes anyone's data, so no list of used notes is kept.
 */

const NOT_KEPT = { 'cache-control': 'no-store' } as const
/** What of the model's answer its reader looks at (`transcription/refusal.ts`). */
const HEARD_HEADERS = ['content-type', 'cf-ai-req-id', 'retry-after'] as const

const refused = (status: number, why: string): Response =>
  Response.json({ error: why }, { status, headers: NOT_KEPT })

const gave = (body: object): Response =>
  Response.json(body, { headers: { ...NOT_KEPT, [EDGE_STATUS_HEADER]: '200' } })

/** The model's answer as it came, its status beside it: a 5xx of its own would be read as this Worker's. */
function passOn(raw: Response): Response {
  const headers = new Headers({ ...NOT_KEPT, [EDGE_STATUS_HEADER]: String(raw.status) })
  for (const name of HEARD_HEADERS) {
    const value = raw.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  return new Response(raw.body, { headers })
}

/** What the ask came to, or null where this Worker was deployed without the binding it needs. */
async function carryOut(ask: EdgeAsk): Promise<Response | null> {
  switch (ask.operation) {
    case 'publish': {
      const room = roomOf(ask.org)
      return room ? gave({ heard: await room.publish(ask.event) }) : null
    }
    case 'count': {
      const room = roomOf(ask.org)
      const { name, policy, units } = ask
      return room ? gave({ allowed: await room.countAllowance(name, policy, units) }) : null
    }
    case 'limit': {
      const limiter = sharedLimiter(ask.limiter)
      return limiter ? gave({ success: (await limiter.limit({ key: ask.key })).success }) : null
    }
    case 'hear': {
      const ai = aiBinding()
      const raw = ai && (await askRaw(ai, ask.audio))
      return raw instanceof Response ? passOn(raw) : null
    }
  }
}

/** The ask in a request our server signed, or the answer that turns the request away. */
async function readAsk(request: Request): Promise<EdgeAsk | Response> {
  const key = await keptNoteKey(new Uint8Array(getEncryptionKey()), 'edge')
  const given = request.headers.get(EDGE_NOTE_HEADER)
  const note = await readNote(key, given, { bound: EDGE_BOUND, now: Date.now() })
  // only who held a real note is told that it is stale: its clock, or ours, is wrong
  if (!note.ok) return note.why === 'stale' ? refused(403, 'stale') : shut()
  const body = await readCappedBytes(request, EDGE_ASK_MAX_BYTES)
  if (!body) return refused(413, 'too large, or cut off')
  if (!sameText(await digestOf(body), note.claims)) return refused(400, 'not what was signed')
  return parseBody(edgeAsk, body) ?? refused(400, 'not an ask this door takes')
}

export async function answerEdgeAsk(request: Request): Promise<Response> {
  if (servedBy() !== 'worker') return shut()
  const ask = await readAsk(request)
  if (ask instanceof Response) return ask
  try {
    return (await carryOut(ask)) ?? refused(503, `the binding for “${ask.operation}” is missing`)
  } catch (error) {
    return refused(502, error instanceof Error ? error.message.slice(0, 200) : 'it broke')
  }
}

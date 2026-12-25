/**
 * The one place the Worker's entry asks where the API lives. While `API_HOME` says our own server, what
 * belongs to the API is answered from there; for everything else, and while the word is `worker`, the
 * answer is null and the app inside this Worker answers as it always did. One question goes there in either
 * case, asked with a body and without: the health question that proves the way before the switch.
 *
 * Framework-free: the Worker's entry bundles it.
 */
import { readVaultKey } from '../live/worker-config'
import { quietWindow } from '../observability/quiet'

import { awayAnswer } from './away'
import { askOrigin, type OriginCall } from './forward'
import { originAddressOf, readApiHome } from './home'
import { keptNoteKey } from './note'
import { asksOurServersHealth, belongsToOrigin } from './routes'
import { strictTarget } from './target'

export interface Gate {
  /** The Worker's settings: `API_HOME`, `API_ORIGIN_URL` and the vault key. */
  readonly env: object
  /** Writes a line to the log and to the error tracker. */
  readonly tell: (line: string) => void
}

/**
 * How long one of the Worker's own calls may take, its answer read to the end: the platform ends a cron and a
 * queue's delivery after 15 minutes, without a word. Given up on before that it is told of, and a queued
 * message is handed back to be tried again; our server goes on with what it had begun, and what it writes is
 * found by that next try.
 */
export const OWN_CALL_MAX_MS = 14 * 60_000

type Send = OriginCall['fetch']

// called as a bare name: a Worker's `fetch` refuses to run as the member of an object
const send: Send = (url, init) => fetch(url, init)
/** The internal routes are all asked with a body, so nothing else has given `init` a signal of its own. */
const sendWithinLimit: Send = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(OWN_CALL_MAX_MS) })

const NO_KEY =
  'TOKEN_ENCRYPTION_KEY is missing or malformed: no request can be signed, so the API stays on the Worker'

/** How long the signed health question waits for our server: under the switch script's ten seconds. */
export const PROBE_WAIT_MS = 8_000

const trouble = quietWindow()

/** One line for a kind of trouble in ten minutes: our server being away is one cause, however many asked. */
function tellQuietly({ tell }: Gate, line: string): void {
  const telling = trouble(line, Date.now())
  if (telling.tell)
    tell(telling.quieted > 0 ? `${line} (${telling.quieted} more since it was last told)` : line)
}

/** What a call to our server at `address` needs, or null without a key to sign with. */
async function signedCall(gate: Gate, address: string, fetch: Send): Promise<OriginCall | null> {
  const secret = readVaultKey(gate.env)
  if (!secret) {
    tellQuietly(gate, NO_KEY)
    return null
  }
  const key = await keptNoteKey(secret, 'forward')
  return { address, key, now: Date.now(), fetch }
}

/** What a call to our server needs, or null while the API lives in this Worker. */
async function originCall(gate: Gate, fetch: Send): Promise<OriginCall | null> {
  const home = readApiHome(gate.env)
  if (home.at === 'ovh') return signedCall(gate, home.address, fetch)
  if (home.trouble) tellQuietly(gate, home.trouble)
  return null
}

/**
 * Our server's own health, asked as every request will be once the API is there. Its answer is handed back
 * as it came; without one, one word says why, to whoever asked: the switch script, never a visitor's page.
 */
async function probeOrigin(request: Request, gate: Gate): Promise<Response | null> {
  const address = originAddressOf(gate.env)
  const call = address ? await signedCall(gate, address, send) : null
  const target = call && strictTarget(new URL(request.url))
  if (!call || !target) return null
  const answer = await askOrigin(request, target, { ...call, headWaitMs: PROBE_WAIT_MS })
  if (answer.came) return answer.response
  tellQuietly(gate, answer.why)
  return Response.json(
    { status: 'unavailable', why: answer.refused ?? 'away' },
    { status: answer.status, headers: { 'cache-control': 'no-store' } },
  )
}

async function askThrough(fetch: Send, request: Request, gate: Gate): Promise<Response | null> {
  const call = await originCall(gate, fetch)
  const target = call && strictTarget(new URL(request.url))
  if (!call || !target) return null
  const answer = await askOrigin(request, target, call)
  if (answer.came) return answer.response
  tellQuietly(gate, answer.why)
  return awayAnswer(request, answer.status)
}

/** The Worker's own call to an internal route, answered where the API lives; null when that is this Worker. */
export function callOrigin(request: Request, gate: Gate): Promise<Response | null> {
  return askThrough(sendWithinLimit, request, gate)
}

/** A visitor's request answered by our server, or null when this Worker answers it. */
export async function answerFromOrigin(request: Request, gate: Gate): Promise<Response | null> {
  const url = new URL(request.url)
  if (asksOurServersHealth(request.method, url)) return probeOrigin(request, gate)
  return belongsToOrigin(request.headers.get('host') ?? url.host, url.pathname)
    ? askThrough(send, request, gate)
    : null
}

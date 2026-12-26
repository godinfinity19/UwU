/**
 * The Worker's half of the way to our own server: a visitor's request signed and sent on, and the app's
 * answer taken back as it was given. An answer counts as our server's only by its mark, so a proxy's error
 * page or a challenge on the way is never shown to anyone. Nothing is sent twice: a request may have been
 * carried out though its answer was lost.
 *
 * Framework-free: the Worker's entry bundles it.
 */
import { within } from '../net/within'

import { openEnvelope } from './envelope'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER, travelsBack, travelsOn } from './headers'
import { writePassage, type Passage } from './passage'

/**
 * How long a request without a body waits for the head of its answer. Our front says something after a
 * minute at the latest (`envelope.ts`), so a longer silence is a way that is broken.
 */
export const HEAD_WAIT_MS = 90_000
/** How long an opened envelope may say nothing, though its front speaks every few seconds. */
export const SILENCE_MS = 45_000

/** Statuses that carry no body, which a Response refuses to be given one for. */
const BODILESS: ReadonlySet<number> = new Set([204, 205, 304])

export interface OriginCall {
  /** Our server's address: an origin, without a path. */
  readonly address: string
  /** The forward door's key (`noteKey`). */
  readonly key: CryptoKey
  readonly now: number
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>
  /** How long the head of the answer is waited for; unnamed, a request without a body has `HEAD_WAIT_MS`. */
  readonly headWaitMs?: number
  readonly silenceMs?: number
}

/** What our server's front can say it lacked in a passage (`passage.ts`). */
const REFUSALS = ['missing', 'stale', 'altered'] as const
export type Refusal = (typeof REFUSALS)[number]

/**
 * The app's answer, or why none came: 502 when it began and was cut, 503 for the rest. `refused` is there
 * when our server answered and would not take the passage.
 */
export type OriginAnswer =
  | { readonly came: true; readonly response: Response }
  | {
      readonly came: false
      readonly status: 502 | 503
      readonly why: string
      readonly refused?: Refusal
    }

const none = (why: string, status: 502 | 503 = 503) => ({ came: false, status, why }) as const
const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function passageOf({ method, headers, url }: Request): Passage {
  const { host, protocol } = new URL(url)
  return {
    host: headers.get('host') ?? host,
    scheme: protocol === 'http:' ? 'http' : 'https',
    address: headers.get('cf-connecting-ip') ?? '',
    country: headers.get('cf-ipcountry') ?? '',
    // an answer to HEAD has no body, so there is nothing to put one in
    unwraps: method !== 'HEAD',
  }
}

async function headersFor(
  request: Request,
  target: string,
  { key, now }: OriginCall,
): Promise<Headers> {
  const headers = new Headers([...request.headers].filter(([name]) => travelsOn(name)))
  headers.set(
    PASSAGE_HEADER,
    await writePassage(key, passageOf(request), { method: request.method, target, now }),
  )
  // a page streamed in pieces and a heartbeat are both held back by whoever gathers bytes to compress them
  headers.set('accept-encoding', 'identity')
  return headers
}

async function send(request: Request, target: string, call: OriginCall): Promise<Response> {
  const init: RequestInit & { duplex: 'half' } = {
    method: request.method,
    headers: await headersFor(request, target, call),
    body: request.body,
    redirect: 'manual',
    cache: 'no-store',
    duplex: 'half',
  }
  // joined as text: parsed as an address of its own, a path could name another host
  const url = `${call.address}${target}`
  // a body takes the visitor as long as their line does, so one is timed only where the caller names a time
  const waitMs = call.headWaitMs ?? (request.body ? null : HEAD_WAIT_MS)
  if (waitMs === null) return call.fetch(url, init)
  return within(waitMs, (signal) => call.fetch(url, { ...init, signal }))
}

type Given = {
  readonly status: number
  readonly headers: Iterable<readonly [string, string]>
  readonly body: ReadableStream<Uint8Array> | null
}

function passBack(
  { status, headers, body }: Given,
  isKept: (name: string) => boolean = travelsBack,
): OriginAnswer {
  const kept = new Headers()
  for (const [name, value] of headers) if (isKept(name)) kept.append(name, value)
  const isBodiless = BODILESS.has(status)
  if (isBodiless) void body?.cancel()
  return { came: true, response: new Response(isBodiless ? null : body, { status, headers: kept }) }
}

/** A length is named of bytes that come as they are; what comes out of an envelope is read to its end. */
const travelsOutOfEnvelope = (name: string): boolean =>
  travelsBack(name) && name.toLowerCase() !== 'content-length'

async function openAnswer(
  envelope: ReadableStream<Uint8Array> | null,
  silenceMs: number,
): Promise<OriginAnswer> {
  if (!envelope)
    return none('our server’s answer was cut on its way: an envelope with nothing in it', 502)
  try {
    return passBack(await openEnvelope(envelope, { silenceMs }), travelsOutOfEnvelope)
  } catch (error) {
    return none(`our server’s answer was cut on its way: ${wordsOf(error)}`, 502)
  }
}

/** Why an answer that is not the app's is none. */
function refusalOf(mark: string | null, status: number): string {
  const [kind, reason] = (mark ?? '').split(':')
  if (kind === ORIGIN_MARK.refused)
    return `our server refused a request the Worker signed: ${reason}`
  if (kind === ORIGIN_MARK.appAway) return 'our server is up and the app on it is not'
  return `our server did not answer: a ${status} that is not its own`
}

/** Asks our server for `target` as the visitor asked the Worker (`strictTarget` of the request's address). */
export async function askOrigin(
  request: Request,
  target: string,
  call: OriginCall,
): Promise<OriginAnswer> {
  let response: Response
  try {
    response = await send(request, target, call)
  } catch (error) {
    return none(`our server could not be reached: ${wordsOf(error)}`)
  }
  const mark = response.headers.get(ORIGIN_HEADER)
  if (mark === ORIGIN_MARK.app) return passBack(response)
  if (mark === ORIGIN_MARK.envelope) return openAnswer(response.body, call.silenceMs ?? SILENCE_MS)
  void response.body?.cancel()
  const refused = REFUSALS.find((one) => mark === `${ORIGIN_MARK.refused}:${one}`)
  const answer = none(refusalOf(mark, response.status))
  return refused ? { ...answer, refused } : answer
}

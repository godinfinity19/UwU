/**
 * The way out of our own server for every request the app sends. Four things are not there as they are on
 * the Worker the app was written for, and all are settled here once, for every caller:
 *
 *  - Node gives an answer up after five minutes, where the app gives a platform fifteen to take a clip.
 *    The limits here are past the app's own longest one, so the app's decides.
 *  - Node looks names up two at a time for the whole process. Here nobody waits for another's (`names.ts`).
 *  - On the Worker nothing private is within reach. Here the database, the engines and the machine itself
 *    are, so no address on the inside of a network is opened but for the hosts the installation names. A
 *    name is judged by the addresses its connection is about to open: a resolver that changes its answer
 *    after the app's own check (`src/lib/net/safe-url.ts`) gains nothing by it.
 *  - A request that failed there says why. Node's says only that it did.
 */
import type { LookupAddress } from 'node:dns'
import type { LookupFunction } from 'node:net'

import type { Agent, Dispatcher } from 'undici-types'

import { INSIDE_ADDRESS_CODE, isIP, isPrivateAddress } from '../src/lib/net/private-address'

import { HEADERS_MAX } from './limits'
import { namesAt, type AddressesOf } from './names'

/** How long an answer may be silent, before its head and between two pieces of its body. */
export const WAIT_MAX_MS = 16 * 60_000

export interface OutboundOptions {
  /** The hosts of our own that stand on the inside of a network: the database's, and this machine for Next. */
  readonly insideHosts: readonly string[]
  readonly waitMaxMs?: number
  readonly addressesOf?: AddressesOf
}

/** Where Node keeps what its own `fetch` sends through (`undici/lib/global.js`). */
const FETCH_DISPATCHER = Symbol.for('undici.globalDispatcher.1')
const held = globalThis as { [FETCH_DISPATCHER]?: Dispatcher }

/** Node's own agent, which no module exports. It is there once a part of `fetch` was used. */
function nodeAgent(): new (options: Agent.Options) => Agent {
  void new Headers()
  const dispatcher = held[FETCH_DISPATCHER]
  if (!dispatcher)
    throw new Error('this version of Node keeps the dispatcher of its fetch elsewhere')
  return dispatcher.constructor as new (options: Agent.Options) => Agent
}

const NodeAgent = nodeAgent()

const refusal = (host: string): NodeJS.ErrnoException =>
  Object.assign(new Error(`${host} is on the inside of a network`), { code: INSIDE_ADDRESS_CODE })

/** Finds where a name leads and hands on what was found, unless one of its addresses is on the inside. */
function judgedLookup(isOurs: (host: string) => boolean, addressesOf: AddressesOf): LookupFunction {
  const judged = async (host: string): Promise<LookupAddress[]> => {
    const addresses = await addressesOf(host)
    const isInside = addresses.some(({ address }) => isPrivateAddress(address))
    if (isInside && !isOurs(host)) throw refusal(host)
    return addresses
  }
  return (host, options, done) =>
    void judged(host).then(
      (addresses) => {
        const [first] = addresses
        if (options.all || !first) return done(null, addresses)
        done(null, first.address, first.family)
      },
      (error: NodeJS.ErrnoException) => done(error, []),
    )
}

/** An address written as one is never looked up, so it is judged before its connection is asked for. */
const judgedLiteral =
  (isOurs: (host: string) => boolean): Dispatcher.DispatcherComposeInterceptor =>
  (dispatch) =>
  (request, handler) => {
    const { hostname } = new URL(String(request.origin))
    if (isIP(hostname) !== 0 && isPrivateAddress(hostname) && !isOurs(hostname))
      throw refusal(hostname)
    return dispatch(request, handler)
  }

export function outboundDispatcher(options: OutboundOptions): Dispatcher {
  const { insideHosts, waitMaxMs = WAIT_MAX_MS, addressesOf = namesAt() } = options
  const isOurs = (host: string): boolean => insideHosts.includes(host)
  const agent = new NodeAgent({
    headersTimeout: waitMaxMs,
    bodyTimeout: waitMaxMs,
    maxHeaderSize: HEADERS_MAX,
    connect: { lookup: judgedLookup(isOurs, addressesOf) },
  })
  return agent.compose(judgedLiteral(isOurs))
}

/**
 * Node says only "fetch failed" and keeps the reason in `cause`, where the app's log lines, written for a Worker, do not
 * look. The reason is added by its code: its words may name an address of our own network, and a page may show them.
 */
function withReason(error: unknown): unknown {
  if (!(error instanceof TypeError) || !(error.cause instanceof Error)) return error
  const { code } = error.cause as NodeJS.ErrnoException
  error.message = `${error.message} (${code ?? error.cause.message})`
  return error
}

/** Sends every `fetch` of this process through the way out. Returns what puts the former way back. */
export function openOutbound(options: OutboundOptions): () => void {
  const former = { dispatcher: held[FETCH_DISPATCHER], fetch: globalThis.fetch }
  held[FETCH_DISPATCHER] = outboundDispatcher(options)
  globalThis.fetch = (input, init) =>
    former.fetch(input, init).catch((error: unknown) => {
      throw withReason(error)
    })
  return () => {
    held[FETCH_DISPATCHER] = former.dispatcher
    globalThis.fetch = former.fetch
  }
}

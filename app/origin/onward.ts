/**
 * The last step of a request on its way in, from the front to Next in the same process: which headers
 * the app reads. Who asked and for which host comes from the signed passage alone, under the names
 * Cloudflare gives them on the Worker, so the app reads one set of headers in both of its homes.
 */
import { travelsBack, travelsOn } from '../src/lib/origin/headers'
import type { Passage } from '../src/lib/origin/passage'

/** Node's raw list: a name, its value, the next name. It keeps a header sent twice as two. */
export type RawHeaders = readonly string[]

const pairsOf = (raw: RawHeaders): [string, string][] =>
  raw.flatMap((name, i): [string, string][] => (i % 2 === 0 ? [[name, raw[i + 1] ?? '']] : []))

function told({ host, scheme, address, country }: Passage): [string, string][] {
  const visitor: [string, string][] = [
    ['x-forwarded-for', address],
    ['cf-connecting-ip', address],
    ['cf-ipcountry', country],
  ]
  return [
    ['host', host],
    ['x-forwarded-host', host],
    ['x-forwarded-proto', scheme],
    ...visitor.filter(([, value]) => value !== ''),
  ]
}

/** What the app is sent for a request the front was sent with `raw`, as a raw list for `http.request`. */
export function onwardHeaders(raw: RawHeaders, passage: Passage): string[] {
  const received = pairsOf(raw)
  const kept = received.filter(([name]) => travelsOn(name))
  // a body cut in chunks is cut in chunks again: without a length or this, its end would be lost
  const isChunked = received.some(([name]) => name.toLowerCase() === 'transfer-encoding')
  const framing: [string, string][] = isChunked ? [['transfer-encoding', 'chunked']] : []
  return [...framing, ...kept, ...told(passage)].flat()
}

/** What the app answered with that travels back, a header sent twice as two. */
export const answerHeaders = (raw: RawHeaders): [string, string][] =>
  pairsOf(raw).filter(([name]) => travelsBack(name))

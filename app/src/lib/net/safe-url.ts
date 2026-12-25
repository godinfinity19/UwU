import 'server-only'

import { isProduction } from '@/lib/env'

import { isIP, isPrivateAddress } from './private-address'
import type { UrlRefusal } from './url-refusal'

export { urlRefusalKey, type UrlRefusal } from './url-refusal'

/**
 * Server-side request forgery guard for URLs the *user* supplies.
 *
 * ## Why this exists
 *
 * Connecting an engine means the server fetches an address someone typed — with
 * their API key in a header. `zod`'s `.url()` is a syntax check, not a
 * destination check: it happily accepts `http://localhost`,
 * `http://169.254.169.254/` (the cloud metadata endpoint), `http://10.0.0.5`, and
 * bare service names like `http://rf-media-worker:8080`. Wherever this code runs
 * next to a private network, those resolve to something real.
 *
 * So the rule is: a user-supplied fetch target must be **https, public, and
 * anonymous** — no credentials in the URL, no private address space, and no name
 * that only means something on the inside.
 *
 * ## Addresses come in more than one spelling
 *
 * The URL parser normalises a host before this file sees it: `0x7f000001` and
 * `2130706433` arrive as `127.0.0.1`, and `[::ffff:127.0.0.1]` arrives as
 * `[::ffff:7f00:1]` — hexadecimal. So an IPv6 literal is parsed into its eight
 * groups and judged by what it IS (loopback, mapped or embedded IPv4, a private
 * or non-routable range), never by how it is written (ISSUES `SEC-44`: the hex
 * form of an IPv4-mapped address used to pass as public). Every DNS answer is
 * judged the same way.
 *
 * ## A name that changes its answer (DNS rebinding)
 *
 * Between the lookup here and the socket the fetch opens, a hostile resolver
 * may answer differently, and this check cannot see it. On our own server that
 * is settled: the connection itself is judged by the address it is about to
 * open (`app/origin/outbound.ts`), for every request the app sends. On the
 * Worker it is not, and there nothing private is within reach.
 *
 * The credential has a defence of its own in both: a stored key is never sent
 * to a destination other than the one it was saved for (`engines/actions.ts`,
 * `engines/access.ts`).
 */

export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: UrlRefusal }

/** Hostnames that only resolve to something on the inside of a network. */
const INTERNAL_SUFFIXES = ['.local', '.internal', '.localhost', '.home.arpa']

const DOH_ENDPOINT = 'https://1.1.1.1/dns-query'
const DOH_TIMEOUT_MS = 5000

function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
}

interface DohRecord {
  type: number
  data: string
}

async function resolveAddresses(host: string): Promise<string[]> {
  const queryType = async (type: 'A' | 'AAAA', numType: number): Promise<string[]> => {
    const res = await fetch(`${DOH_ENDPOINT}?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(DOH_TIMEOUT_MS),
    })
    if (!res.ok) return []
    const json = (await res.json()) as { Answer?: DohRecord[] }
    return (json.Answer ?? []).filter((r) => r.type === numType).map((r) => r.data)
  }

  const [v4, v6] = await Promise.all([queryType('A', 1), queryType('AAAA', 28)])
  return [...v4, ...v6]
}

/**
 * Resolve and vet a user-supplied URL before the server fetches it.
 *
 * @param raw the string as typed
 * @returns the parsed URL, or the reason it is refused (`urlRefusalKey` words it)
 */
export async function assertPublicHttpUrl(raw: string): Promise<UrlVerdict> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, reason: 'invalid' }
  }

  if (url.username || url.password) return { ok: false, reason: 'credentials' }

  const host = url.hostname.toLowerCase()
  // development keeps working against a local engine; production never does
  const devLoopback = !isProduction() && isLoopbackHost(host)

  if (url.protocol !== 'https:' && !devLoopback) return { ok: false, reason: 'notHttps' }
  if (devLoopback) return { ok: true, url }

  if (INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) return { ok: false, reason: 'internalName' }

  const literal = isIP(host)
  // a dotless name is a container or service name, not a public domain
  if (literal === 0 && !host.includes('.')) return { ok: false, reason: 'internalName' }
  if (literal !== 0) return isPrivateAddress(host) ? { ok: false, reason: 'privateAddress' } : { ok: true, url }

  let addresses: string[]
  try {
    addresses = await resolveAddresses(host)
  } catch {
    return { ok: false, reason: 'unresolvable' }
  }
  if (addresses.length === 0) return { ok: false, reason: 'unresolvable' }
  // EVERY answer must be public: one private record is enough to reach inside
  if (addresses.some(isPrivateAddress)) return { ok: false, reason: 'resolvesPrivate' }

  return { ok: true, url }
}

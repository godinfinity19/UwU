import 'server-only'

import { isProduction } from '@/lib/env'
import type { MessageKey } from '@/lib/messages'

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
 * ## What this does NOT solve
 *
 * DNS rebinding. Between the lookup here and the socket the fetch opens, a
 * hostile resolver may answer differently. Closing that needs a pinned-IP agent,
 * which is a bigger change than this seam should carry. It matters less than it
 * looks, because the primary defence for the credential is elsewhere: a stored
 * key is never sent to a destination other than the one it was saved for
 * (`engines/actions.ts`, `engines/access.ts`).
 */

/** Why an address was refused — a code, so the form can say it in either language (`urlRefusalKey`). */
export type UrlRefusal =
  | 'invalid'
  | 'credentials'
  | 'notHttps'
  | 'internalName'
  | 'privateAddress'
  | 'unresolvable'
  | 'resolvesPrivate'

export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: UrlRefusal }

const REFUSAL_KEY: Record<UrlRefusal, MessageKey> = {
  invalid: 'url.refused.invalid',
  credentials: 'url.refused.credentials',
  notHttps: 'url.refused.notHttps',
  internalName: 'url.refused.internalName',
  privateAddress: 'url.refused.privateAddress',
  unresolvable: 'url.refused.unresolvable',
  resolvesPrivate: 'url.refused.resolvesPrivate',
}

/** The message key a form renders for a refused address. */
export function urlRefusalKey(reason: UrlRefusal): MessageKey {
  return REFUSAL_KEY[reason]
}

/** Hostnames that only resolve to something on the inside of a network. */
const INTERNAL_SUFFIXES = ['.local', '.internal', '.localhost', '.home.arpa']

const DOH_ENDPOINT = 'https://1.1.1.1/dns-query'
const DOH_TIMEOUT_MS = 5000

function isIP(host: string): 0 | 4 | 6 {
  const clean = host.replace(/^\[|\]$/g, '')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.').map(Number)
    return parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? 4 : 0
  }
  if (clean.includes(':')) {
    return /^[0-9a-fA-F:.]+$/.test(clean) ? 6 : 0
  }
  return 0
}

function isPrivateIPv4(ip: string): boolean {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = p as [number, number, number, number]
  return (
    a === 0 || // "this network"
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local — the cloud metadata endpoint lives here
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0) || // IETF protocol assignments, TEST-NET-1
    (a === 198 && b >= 18 && b <= 19) || // benchmarking
    a >= 224 // multicast + reserved
  )
}

const IPV4_TAIL = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/
const GROUP = /^[0-9a-f]{1,4}$/

/** An IPv6 literal as its eight 16-bit groups, or null when it is not a valid one. */
export function ipv6Groups(literal: string): number[] | null {
  let text = literal.toLowerCase().replace(/^\[|\]$/g, '')
  // a trailing dotted IPv4 (`::ffff:10.0.0.1`) is two groups written another way
  const tail = IPV4_TAIL.exec(text)
  if (tail?.[1] !== undefined && tail[2] !== undefined) {
    const parts = tail[2].split('.').map(Number)
    if (parts.some((n) => n > 255)) return null
    const [a = 0, b = 0, c = 0, d = 0] = parts
    text = `${tail[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }

  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const elided = halves.length === 2 ? 8 - head.length - rest.length : 0
  if (halves.length === 2 ? elided < 1 : head.length !== 8) return null

  const groups = [...head, ...Array<string>(elided).fill('0'), ...rest]
  if (groups.length !== 8 || !groups.every((g) => GROUP.test(g))) return null
  return groups.map((g) => parseInt(g, 16))
}

/** The IPv4 address carried in two 16-bit groups. */
function ipv4From(high: number, low: number): string {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
}

function isPrivateIPv6(ip: string): boolean {
  const g = ipv6Groups(ip)
  if (!g) return true // unparseable → refuse
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, , g5 = 0, g6 = 0, g7 = 0] = g
  const leadingZero = (n: number) => g.slice(0, n).every((x) => x === 0)

  if (leadingZero(5) && g5 === 0xffff) return isPrivateIPv4(ipv4From(g6, g7)) // ::ffff:a.b.c.d — IPv4-mapped
  if (leadingZero(6)) return true // ::, ::1, and the deprecated IPv4-compatible ::a.b.c.d
  if (g0 === 0x64 && g1 === 0xff9b) return true // NAT64 (64:ff9b::/96, 64:ff9b:1::/48) — IPv4 through a translator
  if (g0 === 0x2002) return isPrivateIPv4(ipv4From(g1, g2)) // 6to4 carries an IPv4 in groups 1–2
  if (g0 === 0x2001 && g1 === 0) return true // Teredo — a tunnelled IPv4 client
  if (g0 === 0x2001 && g1 === 0x0db8) return true // documentation
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true // discard-only 100::/64
  return (
    (g0 & 0xfe00) === 0xfc00 || // unique-local fc00::/7
    (g0 & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (g0 & 0xffc0) === 0xfec0 || // site-local fec0::/10 (deprecated)
    (g0 & 0xff00) === 0xff00 // multicast ff00::/8
  )
}

function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) return isPrivateIPv4(ip)
  if (kind === 6) return isPrivateIPv6(ip)
  return true // unparseable → refuse
}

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

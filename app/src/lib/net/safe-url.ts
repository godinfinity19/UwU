import 'server-only'

import { isProduction } from '@/lib/env'

/**
 * Server-side request forgery guard for URLs the *user* supplies.
 *
 * ## Why this exists
 *
 * `saveAndTestN8n` accepted any string `zod`'s `.url()` would take and then had
 * the server fetch it — with the org's n8n API key in a header. `.url()` is a
 * syntax check, not a destination check: it happily accepts `http://localhost`,
 * `http://169.254.169.254/` (the cloud metadata endpoint), `http://10.0.0.5`, and
 * bare Docker service names like `http://rf-media-worker:8080`. On this VPS those
 * all resolve to something real, and the fetch runs from *inside* the network.
 *
 * So the rule is: a user-supplied fetch target must be **https, public, and
 * anonymous** — no credentials in the URL, no private address space, and no name
 * that only means something on the inside.
 *
 * ## What this does NOT solve
 *
 * DNS rebinding. Between the `lookup` here and the socket the fetch opens, a
 * hostile resolver may answer differently. Closing that needs a pinned-IP agent,
 * which is a bigger change than this seam should carry. It matters far less here
 * than it looks, because the *primary* fix for the credential leak is not this
 * file at all — it is refusing to reuse a stored secret when the destination
 * changed (see `connections/actions.ts`). This narrows an attack that no longer
 * has a secret to steal.
 */

export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: string }

/** Hostnames that only resolve to something on the inside of a network. */
const INTERNAL_SUFFIXES = ['.local', '.internal', '.localhost', '.home.arpa']

/** Development keeps working against a local n8n; production never does. */
const isDev = !isProduction()

const DOH_ENDPOINT = 'https://1.1.1.1/dns-query'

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
    (a === 192 && b === 0) || // IETF protocol assignments
    (a === 198 && b >= 18 && b <= 19) || // benchmarking
    a >= 224 // multicast + reserved
  )
}

function isPrivateIPv6(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, '')
  if (v === '::1' || v === '::') return true
  // IPv4-mapped (::ffff:10.0.0.1) is an IPv4 address wearing a costume.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v)
  if (mapped?.[1]) return isPrivateIPv4(mapped[1])
  return (
    v.startsWith('fc') || // unique-local
    v.startsWith('fd') ||
    v.startsWith('fe80') || // link-local
    v.startsWith('ff') // multicast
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

async function resolvePublicAddresses(host: string): Promise<Array<{ address: string }>> {
  const queryType = async (type: 'A' | 'AAAA', numType: number): Promise<string[]> => {
    const res = await fetch(
      `${DOH_ENDPOINT}?name=${encodeURIComponent(host)}&type=${type}`,
      { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) },
    )
    if (!res.ok) return []
    const json = (await res.json()) as { Answer?: DohRecord[] }
    return (json.Answer ?? []).filter((r) => r.type === numType).map((r) => r.data)
  }

  const [v4, v6] = await Promise.all([queryType('A', 1), queryType('AAAA', 28)])
  return [...v4, ...v6].map((address) => ({ address }))
}

/**
 * Resolve and vet a user-supplied URL before the server fetches it.
 *
 * @param raw the string as typed
 * @returns the parsed URL, or an Arabic reason the owner can act on
 */
export async function assertPublicHttpUrl(raw: string): Promise<UrlVerdict> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, reason: 'Invalid URL.' }
  }

  if (url.username || url.password) {
    return { ok: false, reason: 'Do not include a username or password in the URL.' }
  }

  const host = url.hostname.toLowerCase()
  const devLoopback = isDev && isLoopbackHost(host)

  if (url.protocol !== 'https:' && !devLoopback) {
    return { ok: false, reason: 'URL must start with https — credentials are never sent over an unencrypted connection.' }
  }
  if (devLoopback) return { ok: true, url }

  for (const suffix of INTERNAL_SUFFIXES) {
    if (host.endsWith(suffix)) {
      return { ok: false, reason: 'This is an internal hostname and cannot be used as a destination — use a public address.' }
    }
  }

  // A dotless host is a container/service name, not a public domain.
  if (isIP(host) === 0 && !host.includes('.')) {
    return { ok: false, reason: 'This is an internal hostname and cannot be used as a destination — use a public address.' }
  }

  if (isIP(host) !== 0) {
    if (isPrivateAddress(host)) {
      return { ok: false, reason: 'This is a private or reserved address and cannot be used as a destination.' }
    }
    return { ok: true, url }
  }

  let addresses: Array<{ address: string }>
  try {
    addresses = await resolvePublicAddresses(host)
  } catch {
    return { ok: false, reason: 'Could not resolve domain name — check the URL.' }
  }

  if (addresses.length === 0) {
    return { ok: false, reason: 'Could not resolve domain name — check the URL.' }
  }
  // EVERY answer must be public: one private record is enough to reach inside.
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    return { ok: false, reason: 'This domain resolves to an internal address and cannot be used as a destination.' }
  }

  return { ok: true, url }
}


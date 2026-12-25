/**
 * What an address is: public, or only good on the inside of a network. Judged by its value, never by
 * how it is written (ISSUES `SEC-44`). Framework-free, so a guard outside the app can ask it too.
 */

/** The code of a connection refused because it would open such an address (`app/origin/outbound.ts`). */
export const INSIDE_ADDRESS_CODE = 'ERR_INSIDE_ADDRESS'

/** Whether a request failed because its host led inside once it was connected to: `fetch` keeps the reason in `cause`. */
export function ledInside(error: unknown): boolean {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) return false
  return (error.cause as Error & { code?: unknown }).code === INSIDE_ADDRESS_CODE
}

/** Which kind of address a text is, or 0 for a name. */
export function isIP(host: string): 0 | 4 | 6 {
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

/** Whether an address leads anywhere but to the public internet; what cannot be read counts as private. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) return isPrivateIPv4(ip)
  if (kind === 6) return isPrivateIPv6(ip)
  return true // unparseable → refuse
}

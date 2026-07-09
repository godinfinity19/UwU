import dns from 'node:dns'
import type { LookupFunction } from 'node:net'
import { Agent, fetch as undiciFetch } from 'undici'

/**
 * Resilient server-side fetch for Supabase (and any upstream).
 *
 * The host's DNS (UDP port 53) can be flaky/blocked for `*.supabase.co`
 * (observed ERR_NAME_NOT_RESOLVED / "fetch failed" that comes and goes). This
 * layer makes the app work under any DNS circumstance WITHOUT the user changing
 * their OS DNS:
 *   1. Resolve hostnames over **DNS-over-HTTPS (port 443)** via Cloudflare's
 *      1.1.1.1 IP literal — reliable even when port-53 DNS is broken.
 *   2. Fall back to Cloudflare-over-UDP, then the OS resolver.
 *   3. Cache resolutions, and retry transient failures with exponential backoff.
 *
 * Server-only (uses node:dns + undici). Never import from client components.
 */

const DOH_ENDPOINT = 'https://1.1.1.1/dns-query'
const CACHE_TTL_MS = 5 * 60_000
const dnsCache = new Map<string, { address: string; expires: number }>()

try {
  dns.setServers(['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4'])
} catch {
  /* keep the OS resolver if setServers rejects */
}

interface DohAnswer {
  type: number
  data: string
}

async function resolveViaDoH(hostname: string): Promise<string | null> {
  try {
    const res = await undiciFetch(
      `${DOH_ENDPOINT}?name=${encodeURIComponent(hostname)}&type=A`,
      { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(4000) },
    )
    if (!res.ok) return null
    const json = (await res.json()) as { Answer?: DohAnswer[] }
    // type 1 = A record (skip CNAME=5 entries).
    return json.Answer?.find((a) => a.type === 1)?.data ?? null
  } catch {
    return null
  }
}

const reliableLookup: LookupFunction = (hostname, options, callback) => {
  const now = Date.now()
  // undici calls this with { all: true } and expects an ARRAY of addresses;
  // other callers expect (address, family). Respond in the shape asked for.
  const wantsAll = options.all === true
  const deliver = (address: string): void => {
    if (wantsAll) {
      callback(null, [{ address, family: 4 }])
    } else {
      callback(null, address, 4)
    }
  }

  const cached = dnsCache.get(hostname)
  if (cached && cached.expires > now) {
    deliver(cached.address)
    return
  }

  const remember = (address: string) =>
    dnsCache.set(hostname, { address, expires: now + CACHE_TTL_MS })

  void resolveViaDoH(hostname).then((doh) => {
    if (doh) {
      remember(doh)
      deliver(doh)
      return
    }
    // Fallback: Cloudflare over UDP, then the OS resolver (which handles `all`).
    dns.resolve4(hostname, (err, addresses) => {
      const address = addresses?.[0]
      if (!err && address) {
        remember(address)
        deliver(address)
        return
      }
      dns.lookup(hostname, options, callback)
    })
  })
}

const dispatcher = new Agent({
  connect: { lookup: reliableLookup, timeout: 15_000 },
  headersTimeout: 20_000,
  bodyTimeout: 30_000,
})

const NON_TRANSIENT_CODES = new Set(['ERR_INVALID_URL', 'ABORT_ERR'])

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const e = error as { code?: string; cause?: { code?: string } }
  return e.cause?.code ?? e.code
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * fetch with DoH-resolving dispatcher + retry-on-transient-error.
 * Cast to the DOM `fetch` type so it drops into `@supabase/ssr`'s `global.fetch`.
 */
export const resilientFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const attempts = 6
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const undiciInput = input as unknown as Parameters<typeof undiciFetch>[0]
      const undiciInit = { ...(init ?? {}), dispatcher } as unknown as Parameters<
        typeof undiciFetch
      >[1]
      return await undiciFetch(undiciInput, undiciInit)
    } catch (error) {
      lastError = error
      const code = errorCode(error)
      // Retry network/DNS blips ("fetch failed" often has no code); bail on clear
      // client errors (bad URL, caller abort).
      if (code && NON_TRANSIENT_CODES.has(code)) throw error
      await delay(Math.min(2000, 250 * 2 ** attempt))
    }
  }
  throw lastError
}) as unknown as typeof fetch

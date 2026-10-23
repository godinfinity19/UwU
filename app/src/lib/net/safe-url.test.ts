import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MESSAGES } from '@/lib/messages'

/**
 * The SSRF guard, judged the way an attacker would probe it: every spelling of
 * an inside address — decimal, hexadecimal, IPv4 inside IPv6, a name whose DNS
 * answer points inside — must be refused, and an ordinary public engine must
 * pass. DNS goes through a fake DNS-over-HTTPS answer; nothing leaves the test.
 */

const env = vi.hoisted(() => ({ production: true }))
vi.mock('@/lib/env', () => ({ isProduction: () => env.production }))

const { assertPublicHttpUrl, ipv6Groups, urlRefusalKey } = await import('./safe-url')

type Answers = { A?: string[]; AAAA?: string[] }

/** A DNS-over-HTTPS resolver that knows `zone`, and fails on anything else. */
function dns(zone: Record<string, Answers>) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    expect(url.origin).toBe('https://1.1.1.1')
    const name = url.searchParams.get('name') ?? ''
    const type = url.searchParams.get('type') === 'AAAA' ? 'AAAA' : 'A'
    const records = zone[name]?.[type] ?? []
    const body = { Answer: records.map((data) => ({ type: type === 'A' ? 1 : 28, data })) }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/dns-json' } })
  })
}

const refused = async (raw: string) => {
  const verdict = await assertPublicHttpUrl(raw)
  return verdict.ok ? null : verdict.reason
}

beforeEach(() => {
  env.production = true
  dns({})
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('assertPublicHttpUrl — the address itself', () => {
  it('refuses what is not an https address, or carries credentials', async () => {
    expect(await refused('not a url')).toBe('invalid')
    expect(await refused('http://n8n.example.com')).toBe('notHttps')
    expect(await refused('ftp://n8n.example.com')).toBe('notHttps')
    expect(await refused('https://admin:secret@n8n.example.com')).toBe('credentials')
  })

  it('refuses names that only mean something on the inside', async () => {
    for (const raw of ['https://rf-media-worker:8080', 'https://n8n.local', 'https://box.internal', 'https://x.localhost', 'https://router.home.arpa']) {
      expect(await refused(raw), raw).toBe('internalName')
    }
  })

  it('refuses every spelling of a private IPv4 address', async () => {
    for (const raw of [
      'https://127.0.0.1',
      'https://0x7f000001', // hexadecimal — the URL parser turns it into 127.0.0.1
      'https://2130706433', // one decimal number
      'https://0.0.0.0',
      'https://10.1.2.3',
      'https://172.20.0.1',
      'https://192.168.1.10',
      'https://100.64.0.1',
      'https://169.254.169.254', // cloud metadata
      'https://224.0.0.1',
    ]) {
      expect(await refused(raw), raw).toBe('privateAddress')
    }
  })

  it('refuses IPv6 that is loopback, private, or an IPv4 inside wearing an IPv6 costume (SEC-44)', async () => {
    for (const raw of [
      'https://[::1]',
      'https://[::]',
      'https://[::ffff:127.0.0.1]', // the parser rewrites it as [::ffff:7f00:1] — the form that used to pass
      'https://[::ffff:7f00:1]',
      'https://[::ffff:a9fe:a9fe]', // 169.254.169.254
      'https://[::7f00:1]', // IPv4-compatible (deprecated)
      'https://[64:ff9b::7f00:1]', // NAT64
      'https://[2002:7f00:1::]', // 6to4 carrying 127.0.0.1
      'https://[2001:0:4136:e378::1]', // Teredo
      'https://[2001:db8::1]', // documentation
      'https://[fd12:3456::1]', // unique-local
      'https://[fe80::1]',
      'https://[fe90::1]', // still link-local (fe80::/10)
      'https://[fec0::1]', // site-local
      'https://[ff02::1]', // multicast
    ]) {
      expect(await refused(raw), raw).toBe('privateAddress')
    }
  })

  it('lets a public address through, in either family', async () => {
    for (const raw of ['https://1.1.1.1', 'https://[2606:4700:4700::1111]', 'https://[2002:0808:0808::1]', 'https://[::ffff:8.8.8.8]']) {
      expect(await refused(raw), raw).toBeNull()
    }
  })
})

describe('assertPublicHttpUrl — names', () => {
  it('passes a name whose every answer is public', async () => {
    dns({ 'n8n.example.com': { A: ['93.184.216.34'], AAAA: ['2606:2800:220:1:248:1893:25c8:1946'] } })
    const verdict = await assertPublicHttpUrl('https://n8n.example.com/')
    expect(verdict.ok && verdict.url.hostname).toBe('n8n.example.com')
  })

  it('refuses a name with even one answer inside — in either record type, in any spelling', async () => {
    dns({
      'a.example.com': { A: ['93.184.216.34', '10.0.0.5'] },
      'aaaa.example.com': { A: ['93.184.216.34'], AAAA: ['::ffff:7f00:1'] },
      'meta.example.com': { A: ['169.254.169.254'] },
    })
    for (const host of ['a.example.com', 'aaaa.example.com', 'meta.example.com']) {
      expect(await refused(`https://${host}`), host).toBe('resolvesPrivate')
    }
  })

  it('refuses a name that does not resolve, or a resolver that fails', async () => {
    expect(await refused('https://nowhere.example.com')).toBe('unresolvable')
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    expect(await refused('https://n8n.example.com')).toBe('unresolvable')
  })
})

describe('development', () => {
  it('reaches a local engine over plain http only outside production', async () => {
    env.production = false
    expect(await refused('http://localhost:5678')).toBeNull()
    expect(await refused('http://127.0.0.1:5678')).toBeNull()
    expect(await refused('http://10.0.0.5')).toBe('notHttps')
    env.production = true
    expect(await refused('http://localhost:5678')).toBe('notHttps')
  })
})

describe('ipv6Groups', () => {
  it('reads every valid spelling to the same eight groups', () => {
    const loopbackMapped = [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]
    expect(ipv6Groups('::ffff:127.0.0.1')).toEqual(loopbackMapped)
    expect(ipv6Groups('[::ffff:7f00:1]')).toEqual(loopbackMapped)
    expect(ipv6Groups('0:0:0:0:0:ffff:7f00:0001')).toEqual(loopbackMapped)
    expect(ipv6Groups('::')).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
    expect(ipv6Groups('fe80::')).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 0])
  })

  it('refuses what is not an IPv6 address', () => {
    for (const bad of ['1::2::3', '12345::', ':1:2:3:4:5:6:7', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9', '::ffff:300.1.1.1', 'g::1', '1:2:3:4:5:6:7::8']) {
      expect(ipv6Groups(bad), bad).toBeNull()
    }
  })
})

describe('urlRefusalKey', () => {
  it('words every refusal in both languages', () => {
    for (const reason of ['invalid', 'credentials', 'notHttps', 'internalName', 'privateAddress', 'unresolvable', 'resolvesPrivate'] as const) {
      const key = urlRefusalKey(reason)
      expect(MESSAGES.en[key].length, reason).toBeGreaterThan(0)
      expect(MESSAGES.ar[key].length, reason).toBeGreaterThan(0)
    }
  })
})

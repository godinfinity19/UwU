import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * What leaves for the error tracker when a page reports an error, read where it leaves: the SDK's own handler runs
 * (not a stand-in, as in `route.test.ts`), and the request it sends is caught at `fetch`. Cloudflare writes every
 * visitor's address on the request (`cf-connecting-ip`), and the SDK's handler would pass it on as
 * `X-Sentry-Forwarded-For`, from which the tracker reads a city (ISSUES `ME-178`); the privacy policy names nothing
 * of the kind.
 */

const DSN = 'https://0123456789abcdef@errors.example.com/7'
const VISITOR = '203.0.113.9'

vi.mock('@/lib/env', () => ({
  errorReportingSettings: () => ({ dsn: DSN, environment: 'production', release: null }),
}))

import { POST } from './route'

/**
 * The `Request` a route meets on workerd under OpenNext: `.open-next/cloudflare/init.js` puts its own class in
 * `globalThis.Request`, and a request handed to it as `input` is read as an address ("TypeError: Invalid URL:
 * [object Request]", measured on the bundle 2026-11-23, the tunnel answering 500). Node takes one, so this class
 * stands in for workerd.
 */
class RequestOnWorkerd extends Request {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    if (typeof input !== 'string' && !(input instanceof URL)) throw new TypeError(`Invalid URL: ${String(input)}`)
    super(input, init)
  }
}

/** An error report as the browser's SDK sends it: an envelope whose first line names the DSN. */
function report(headers: Record<string, string>): Request {
  const body = [{ dsn: DSN, sent_at: '2026-11-23T04:11:26.535Z' }, { type: 'event' }, { message: 'it broke' }]
    .map((line) => JSON.stringify(line))
    .join('\n')
  return new Request('https://dashboard.example.com/api/monitoring', {
    method: 'POST',
    body,
    headers: { 'content-type': 'text/plain;charset=UTF-8', 'content-length': String(new TextEncoder().encode(body).length), ...headers },
  })
}

describe('what the tunnel sends on to the tracker', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('carries the envelope to the DSN, and no address of the visitor', async () => {
    const sent: { url: string; headers: [string, string][]; body: string }[] = []
    vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit = {}) => {
      sent.push({ url: String(url), headers: [...new Headers(init.headers)], body: await new Response(init.body).text() })
      return new Response(null, { status: 200 })
    })

    const response = await POST(
      report({
        'cf-connecting-ip': VISITOR,
        'cf-connecting-ipv6': '2001:db8::9',
        'true-client-ip': VISITOR,
        'x-forwarded-for': `${VISITOR}, 10.0.0.1`,
        'x-real-ip': VISITOR,
        forwarded: `for=${VISITOR}`,
        'user-agent': 'Mozilla/5.0',
      }),
    )

    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    const [forwarded] = sent
    expect(forwarded?.url).toContain('https://errors.example.com/api/7/envelope/')
    expect(forwarded?.body).toContain('"message":"it broke"')
    expect(forwarded?.headers.map(([name]) => name)).not.toContain('x-sentry-forwarded-for')
    expect(JSON.stringify(forwarded?.headers)).not.toMatch(/203\.0\.113\.9|2001:db8::9/)
  })

  it('builds its copy of the report from its parts, as the Worker in production needs', async () => {
    const incoming = report({ 'cf-connecting-ip': VISITOR })
    const sent: string[] = []
    vi.stubGlobal('fetch', async (_url: string | URL, init: RequestInit = {}) => {
      sent.push(await new Response(init.body).text())
      return new Response(null, { status: 200 })
    })
    vi.stubGlobal('Request', RequestOnWorkerd)

    const response = await POST(incoming)

    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('"message":"it broke"')
  })
})

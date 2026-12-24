import { browserSessionIntegration, browserTracingIntegration, dedupeIntegration, globalHandlersIntegration } from '@sentry/browser'
import { createStackParser, hasSpansEnabled, shouldPropagateTraceForUrl } from '@sentry/core'
import type { Breadcrumb, ErrorEvent } from '@sentry/nextjs'
import { CloudflareClient, type CloudflareOptions } from '@sentry/nextjs/cloudflare'
import { describe, expect, it } from 'vitest'

import { ERROR_TUNNEL_PATH } from '@/lib/site-paths'
import { isFromEarlierBuild } from '@/lib/stale-build'

import {
  browserReportingOptions,
  readDsn,
  scrubBreadcrumb,
  scrubEvent,
  serverReportingOptions,
  STALE_BUILD_PATTERNS,
  stripQuery,
} from './error-reporting'

const DSN = 'https://0123456789abcdef0123456789abcdef@o4508000000000000.ingest.de.sentry.io/4508000000000001'
const GLITCHTIP_DSN = 'https://0123456789abcdef0123456789abcdef@errors.example.com/7'
const TOKEN = 'EAAB-a-meta-token-that-must-never-leave'
/** Where the Worker sends requests of its own: a platform's API, a customer's engine, the database. */
const OUTGOING = ['https://graph.facebook.com/v25.0/me', 'https://n8n.example.com/webhook/clips', 'https://project.supabase.co/rest/v1/workflow_runs']
/** A frame for every line of a stack, as the Worker's minified bundle gives: the frames a made-up stack would carry. */
const EVERY_LINE = createStackParser([0, () => ({ filename: '/index.js', function: 'o', in_app: true })])

/** What the Worker's own client (the one `withSentry` makes) builds from `captureMessage(line)`, sent nowhere. */
async function messageFrom(options: CloudflareOptions, line: string) {
  const client = new CloudflareClient({
    ...options,
    stackParser: EVERY_LINE,
    integrations: [],
    transport: () => ({ send: async () => ({}), flush: async () => true }),
  })
  return client.eventFromMessage(line, 'error', { syntheticException: new Error(line) })
}

describe('a DSN', () => {
  it('is taken from Sentry and from any server that speaks its protocol', () => {
    expect(readDsn(DSN)).toBe(DSN)
    expect(readDsn(GLITCHTIP_DSN)).toBe(GLITCHTIP_DSN)
    expect(readDsn(`  ${DSN}  `)).toBe(DSN)
  })

  it('is refused without https, a key or a project, and when it is not one', () => {
    for (const raw of [
      DSN.replace('https:', 'http:'),
      'https://o4508000000000000.ingest.de.sentry.io/4508000000000001',
      'https://0123456789abcdef@errors.example.com/',
      'https://0123456789abcdef@errors.example.com/project',
      'not a dsn',
      '',
      undefined,
      null,
      42,
    ]) {
      expect(readDsn(raw), String(raw)).toBeNull()
    }
  })
})

describe('the options', () => {
  it('leave reporting off when there is no DSN', () => {
    expect(serverReportingOptions({ dsn: '' })).toBeUndefined()
    expect(serverReportingOptions({ dsn: undefined })).toBeUndefined()
    expect(browserReportingOptions({ dsn: 'not a dsn' })).toBeNull()
  })

  it('collect nothing that names a person, and nothing a token could hide in', () => {
    for (const options of [serverReportingOptions({ dsn: DSN }), browserReportingOptions({ dsn: DSN })]) {
      expect(options?.dataCollection).toMatchObject({
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        queues: false,
        stackFrameVariables: false,
      })
      expect(options?.beforeSend).toBe(scrubEvent)
      expect(options?.beforeBreadcrumb).toBe(scrubBreadcrumb)
    }
  })

  it('send errors only: no request leaves with a trace header of ours, and no span is made', () => {
    const sides = { worker: serverReportingOptions({ dsn: DSN }), browser: browserReportingOptions({ dsn: DSN }) }
    for (const [side, options] of Object.entries(sides)) {
      if (!options) throw new Error(`no ${side} options for a usable DSN`)
      for (const url of OUTGOING) expect(shouldPropagateTraceForUrl(url, options.tracePropagationTargets), `${side} → ${url}`).toBe(false)
      expect(hasSpansEnabled(options), side).toBe(false)
    }
    // with no list the SDK sends `sentry-trace` and `baggage` to every address: what the empty list is for
    expect(shouldPropagateTraceForUrl(OUTGOING[0], undefined)).toBe(true)
    // and a rate of 0 is not "off": it switches spans on and samples none of them
    expect(hasSpansEnabled({ tracesSampleRate: 0 })).toBe(true)
  })

  it('tell the Worker’s message in its own words, with no stack made up for it (BUG-62)', async () => {
    const options = serverReportingOptions({ dsn: DSN })
    if (!options) throw new Error('no Worker options for a usable DSN')
    const line = 'a clip was not sent to instagram: malformed: Meta holds 0 of 144079417 bytes'
    const told = await messageFrom(options, line)
    expect(told.message).toBe(line)
    expect(told.exception).toBeUndefined()
    // the SDK's own default makes the message an exception with no type, which the tracker filed under the name of
    // the minified bundle's top frame: the first refusal it heard became the issue «o» (UWUMAT9-APP-6, 2026-12-17)
    const { attachStacktrace: _ours, ...sdkDefault } = options
    const madeUp = (await messageFrom(sdkDefault, line)).exception?.values?.[0]
    expect(madeUp?.value).toBe(line)
    expect(madeUp?.type).toBeUndefined()
    expect(madeUp?.stacktrace?.frames?.at(-1)?.function).toBe('o')
  })

  it('send no session from the browser for a page that broke nothing, and make no span there', () => {
    const integrations = browserReportingOptions({ dsn: DSN })?.integrations
    if (typeof integrations !== 'function') throw new Error('the browser options leave the default integrations as they are')
    const defaults = [globalHandlersIntegration(), browserSessionIntegration(), dedupeIntegration(), browserTracingIntegration()]
    expect(integrations(defaults).map((integration) => integration.name)).toEqual(['GlobalHandlers', 'Dedupe'])
  })

  it('name the environment and the release, or say they are unknown', () => {
    const named = browserReportingOptions({ dsn: DSN, environment: 'production', release: 'a360b22f' })
    expect(named?.environment).toBe('production')
    expect(named?.release).toBe('a360b22f')
    const odd = browserReportingOptions({ dsn: DSN, environment: 'Prod <script>', release: 'not a commit' })
    expect(odd?.environment).toBe('unknown')
    expect(odd?.release).toBeUndefined()
    expect(serverReportingOptions({ dsn: DSN, environment: 'development' })?.environment).toBe('development')
  })

  it('send the browser through our own address, so the page talks to no other host', () => {
    expect(browserReportingOptions({ dsn: DSN })?.tunnel).toBe(ERROR_TUNNEL_PATH)
    expect(ERROR_TUNNEL_PATH).toBe('/api/monitoring')
  })

  it('leave out a page from an earlier build in the browser', () => {
    expect(browserReportingOptions({ dsn: DSN })?.ignoreErrors).toEqual([...STALE_BUILD_PATTERNS])
  })
})

describe('an address', () => {
  it('loses its query and its fragment, and keeps its path', () => {
    expect(stripQuery(`https://graph.facebook.com/v25.0/123?fields=id&access_token=${TOKEN}`)).toBe('https://graph.facebook.com/v25.0/123')
    expect(stripQuery('/auth/facebook/callback?code=abc&state=xyz')).toBe('/auth/facebook/callback')
    expect(stripQuery('/workflows/long-to-shorts#clip-2')).toBe('/workflows/long-to-shorts')
    expect(stripQuery('/overview')).toBe('/overview')
  })
})

describe('a breadcrumb', () => {
  it('keeps where a request went and loses what it carried', () => {
    const crumb: Breadcrumb = { category: 'fetch', data: { method: 'GET', url: `https://graph.facebook.com/me?access_token=${TOKEN}`, status_code: 400 } }
    const kept = scrubBreadcrumb(crumb)
    expect(kept?.data).toEqual({ method: 'GET', url: 'https://graph.facebook.com/me', status_code: 400 })
  })

  it('loses the query of a navigation and of an address written in a line', () => {
    const navigation = scrubBreadcrumb({ category: 'navigation', data: { from: '/login?next=%2Fbilling', to: '/auth/google/callback?code=abc' } })
    expect(navigation?.data).toEqual({ from: '/login', to: '/auth/google/callback' })
    const line = scrubBreadcrumb({ category: 'console', message: `[publishing] read https://graph.facebook.com/v25.0/1?access_token=${TOKEN} failed` })
    expect(line?.message).toBe('[publishing] read https://graph.facebook.com/v25.0/1 failed')
  })

  it('keeps a line of the log as its words, never what was written beside them: a database error quotes the row it refused', () => {
    const refusal = { code: '23505', message: 'duplicate key value violates unique constraint', details: 'Key (email)=(owner@example.com) already exists.' }
    const line = scrubBreadcrumb({ category: 'console', level: 'error', message: '[live] a run event could not be stored [object Object]', data: { arguments: ['[live] a run event could not be stored', refusal], logger: 'console' } })
    expect(line?.message).toBe('[live] a run event could not be stored [object Object]')
    expect(JSON.stringify(line)).not.toContain('owner@example.com')
  })
})

describe('an event', () => {
  it('keeps the page and the method of its request, and nothing else of it or of the person', () => {
    const event = {
      type: undefined,
      request: {
        url: '/auth/tiktok/callback?code=abc&state=xyz',
        method: 'GET',
        query_string: 'code=abc&state=xyz',
        cookies: { 'sb-access-token': TOKEN },
        headers: { cookie: `sb=${TOKEN}`, 'user-agent': 'x' },
        data: { password: 'hunter2' },
      },
      user: { id: 'u1', email: 'owner@example.com', ip_address: '203.0.113.9' },
      breadcrumbs: [{ category: 'fetch', data: { url: `https://open.tiktokapis.com/v2/x?access_token=${TOKEN}` } }],
      exception: { values: [{ type: 'Error', value: `upload to https://rupload.facebook.com/ig-api-upload/v25.0/1?access_token=${TOKEN} failed` }] },
    } as ErrorEvent

    const scrubbed = scrubEvent(event)

    expect(scrubbed.request).toEqual({ url: '/auth/tiktok/callback', method: 'GET' })
    expect(scrubbed.user).toBeUndefined()
    expect(JSON.stringify(scrubbed)).not.toContain(TOKEN)
    expect(JSON.stringify(scrubbed)).not.toContain('owner@example.com')
    expect(scrubbed.exception?.values?.[0]?.value).toBe('upload to https://rupload.facebook.com/ig-api-upload/v25.0/1 failed')
  })

  it('asks the tracker not to read the address it came from', () => {
    // the browser's SDK says so itself; the Worker's does not, and an event of its own arrived with the sender's
    // address and a city (ISSUES ME-178)
    const fromTheWorker = scrubEvent({ type: undefined, sdk: { name: 'sentry.javascript.cloudflare', version: '11.12.0' } } as ErrorEvent)
    expect(fromTheWorker.sdk).toMatchObject({ name: 'sentry.javascript.cloudflare', settings: { infer_ip: 'never' } })
    expect(scrubEvent({ type: undefined } as ErrorEvent).sdk?.settings?.infer_ip).toBe('never')
  })
})

describe('a page from an earlier build', () => {
  it('means the same to the SDK as it does to an error boundary', () => {
    const samples = [
      Object.assign(new Error('Loading chunk 812 failed.'), { name: 'ChunkLoadError' }),
      new Error('Loading chunk 812 failed. (error: https://dashboard.example.com/_next/static/chunks/812.js)'),
      new Error('Loading CSS chunk 3 failed.'),
      new Error('Cannot read properties of undefined'),
      new TypeError('fetch failed'),
    ]
    for (const error of samples) {
      const asTheSdkReadsIt = `${error.name}: ${error.message}`
      expect(STALE_BUILD_PATTERNS.some((pattern) => pattern.test(asTheSdkReadsIt)), error.message).toBe(isFromEarlierBuild(error))
    }
  })
})

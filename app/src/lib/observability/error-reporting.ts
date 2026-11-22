import type { Breadcrumb, BrowserOptions, ErrorEvent } from '@sentry/nextjs'
import type { CloudflareOptions } from '@sentry/nextjs/cloudflare'

/**
 * ── Error reporting (ADR-130) ────────────────────────────────────────────────
 *
 * What the Worker and the browser send to the error tracker when something breaks, and what they never send.
 * The tracker is the one a DSN names: Sentry today, and any server that speaks its protocol (GlitchTip, or a
 * Sentry of our own) by changing that DSN and nothing else. No DSN, no client: reporting is off.
 *
 * Nothing that names a person is collected, and nothing a token can hide in: no cookies, headers, bodies, query
 * strings, user fields or local variables of a stack frame, and every address loses its query before it leaves
 * (a Graph API call carries its `access_token` in the query, `lib/meta/graph.ts`). Errors only: no tracing,
 * which the Worker's own logs and traces carry to ClickStack instead.
 *
 * Framework-free at run time (the Worker's entry imports it, ADR-091): the Sentry imports are types.
 */

/** Where the browser posts its reports: our own origin, so the page talks to no other host (CSP `connect-src 'self'`). */
export const ERROR_TUNNEL_PATH = '/api/monitoring'

/** The meta tag the root layout writes the browser's settings into; no tag, no reporting. */
export const ERROR_REPORTING_META = 'uwu-errors'

/**
 * A page asking for the chunks of a build that a deploy has replaced (ISSUES `INF-8`): an open tab from an earlier
 * version, not a failure, so a deploy does not file an error for every tab left open. The same test as
 * `isFromEarlierBuild` (`lib/stale-build.ts`, which a boundary asks), written as the text the SDK's `ignoreErrors`
 * matches (`Type: message`) for an error no boundary caught; a test holds the two to one meaning.
 */
export const STALE_BUILD_PATTERNS: readonly RegExp[] = [/^ChunkLoadError:/, /Loading (CSS )?chunk \S+ failed/i]

const ENVIRONMENT = /^[a-z][a-z0-9-]{0,31}$/
const RELEASE = /^[0-9a-f]{7,40}$/
const PROJECT_AT_END = /\/\d+$/
const URL_WITH_QUERY = /(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/g
const ADDRESS_FIELDS = ['url', 'from', 'to'] as const

/** Collected by nothing: each category the SDK could fill, switched off. */
const NOTHING_PERSONAL = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
} satisfies NonNullable<CloudflareOptions['dataCollection']>

/** The DSN to send to, or null: https, a public key and no secret, and a numeric project at the end of the path. */
export function readDsn(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  try {
    const url = new URL(text)
    const usable = url.protocol === 'https:' && url.username !== '' && url.password === '' && PROJECT_AT_END.test(url.pathname)
    return usable && url.search === '' && url.hash === '' ? text : null
  } catch {
    return null
  }
}

const environmentOf = (raw: unknown): string => (typeof raw === 'string' && ENVIRONMENT.test(raw.trim()) ? raw.trim() : 'unknown')
const releaseOf = (raw: unknown): string | undefined => (typeof raw === 'string' && RELEASE.test(raw.trim()) ? raw.trim() : undefined)

/** An address without its query and its fragment, where a token or a sign-in code would travel. */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/)
  return cut === -1 ? url : url.slice(0, cut)
}

/** Every address written in a line, without its query. */
const stripQueries = (text: string): string => text.replace(URL_WITH_QUERY, '$1')

/** A breadcrumb with where a request or a navigation went, and nothing it carried. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  const data = breadcrumb.data
  if (data) {
    for (const field of ADDRESS_FIELDS) {
      const value: unknown = data[field]
      if (typeof value === 'string') data[field] = stripQuery(value)
    }
  }
  if (typeof breadcrumb.message === 'string') breadcrumb.message = stripQueries(breadcrumb.message)
  return breadcrumb
}

/** An event with the page and method of its request and nothing else of it, no person, and no address's query. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const request = event.request
  if (request) {
    const kept: NonNullable<ErrorEvent['request']> = {}
    if (request.url) kept.url = stripQuery(request.url)
    if (request.method) kept.method = request.method
    event.request = kept
  }
  delete event.user
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((crumb): crumb is Breadcrumb => crumb !== null)
  }
  for (const value of event.exception?.values ?? []) {
    if (value.value) value.value = stripQueries(value.value)
  }
  if (event.message) event.message = stripQueries(event.message)
  return event
}

/** What both sides send with, and what they never collect. */
function common(dsn: string, environment: unknown) {
  return {
    dsn,
    environment: environmentOf(environment),
    dataCollection: NOTHING_PERSONAL,
    tracesSampleRate: 0,
    maxBreadcrumbs: 50,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  }
}

/** The Worker's options for `withSentry`, or undefined (no client) when it has no usable DSN. */
export function serverReportingOptions(settings: { dsn?: unknown; environment?: unknown }): CloudflareOptions | undefined {
  const dsn = readDsn(settings.dsn)
  return dsn ? common(dsn, settings.environment) : undefined
}

/** The browser's options, or null when the page carries no usable DSN. */
export function browserReportingOptions(settings: { dsn?: unknown; environment?: unknown; release?: unknown }): BrowserOptions | null {
  const dsn = readDsn(settings.dsn)
  if (!dsn) return null
  return { ...common(dsn, settings.environment), release: releaseOf(settings.release), tunnel: ERROR_TUNNEL_PATH, ignoreErrors: [...STALE_BUILD_PATTERNS] }
}

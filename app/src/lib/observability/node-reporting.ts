import {
  addBreadcrumb,
  consoleIntegration,
  dedupeIntegration,
  eventFiltersIntegration,
  functionToStringIntegration,
  httpServerIntegration,
  init,
  linkedErrorsIntegration,
  requestDataIntegration,
  rewriteFramesIntegration,
} from '@sentry/nextjs'

import { ownServerReportingOptions } from './error-reporting'

/**
 * The error tracker on our own server, where no `withSentry` stands around a request as in `worker/index.ts`: started
 * once, by `instrumentation.ts`. What it sends is what the Worker sends. The SDK's defaults for Node send more (the
 * machine's name and memory, the packages it holds, a session for every minute, the lines of code around a frame), so
 * what is used is named here, and an upgrade that adds a default adds nothing to what leaves.
 */
export function startNodeReporting(settings: {
  dsn?: unknown
  environment?: unknown
  release?: unknown
}): void {
  const options = ownServerReportingOptions(settings)
  if (!options) return
  init({
    ...options,
    includeServerName: false,
    enableRuntimeChannelInjection: false,
    defaultIntegrations: [
      dedupeIntegration(),
      eventFiltersIntegration(),
      functionToStringIntegration(),
      linkedErrorsIntegration(),
      // each request in a scope of its own, so a failure tells of nobody else's
      httpServerIntegration({ sessions: false, maxRequestBodySize: 'none' }),
      requestDataIntegration(),
      consoleIntegration(),
      requestsSent(),
      rewriteFramesIntegration({
        iteratee: (frame) => ({ ...frame, filename: inTheBuild(frame.filename) }),
      }),
    ],
  })
}

/** A file of the build by its place in it: where a release stands on our server is nobody's to read. */
const inTheBuild = (filename: string | undefined): string | undefined =>
  filename?.replace(/^.*\/\.next\//, 'app:///_next/')

/**
 * Each request the app sends, told beside a failure as on the Worker. The SDK's own for Node hears of an answer from
 * the connection it came by, which another visitor's request may have opened, and tells that visitor's failure of it.
 */
function requestsSent() {
  return {
    name: 'RequestsSent',
    setupOnce() {
      const send = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        const asked = input instanceof Request ? input : { method: 'GET', url: String(input) }
        const data = { method: init?.method?.toUpperCase() ?? asked.method, url: asked.url }
        try {
          const answer = await send(input, init)
          addBreadcrumb({
            category: 'fetch',
            type: 'http',
            level: levelOf(answer.status),
            data: { ...data, status_code: answer.status },
          })
          return answer
        } catch (error) {
          addBreadcrumb({ category: 'fetch', type: 'http', level: 'error', data })
          throw error
        }
      }
    },
  }
}

function levelOf(status: number): 'error' | 'warning' | undefined {
  if (status >= 500) return 'error'
  return status >= 400 ? 'warning' : undefined
}

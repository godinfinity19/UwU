/**
 * The server errors Next catches itself (a Server Component, a route handler, a server action, the middleware)
 * reach the error tracker through this hook (ADR-130). On the Worker the client is made by `withSentry` in
 * `worker/index.ts`, from the Worker's DSN; with no DSN there is no client and this reports nothing.
 */
export { captureRequestError as onRequestError } from '@sentry/nextjs'

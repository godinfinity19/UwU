# Research: resilient run following and silent send failures (2026-12-16)

Asked before ADR-169, after two incidents of 2026-12-15 on customer zero (ISSUES `BUG-58`, `BUG-59`): a run's card
that stopped moving for three hours while the run finished, and a publish that answered "No answer came" for every
account while no request reached the Worker. Written by the one research subagent of the round (Opus 5.5, medium);
each claim below is the subagent's, with its source. **Re-read by the main session** marks a claim checked against
the source before it was relied on; anything else is a claim, not a measurement.

## 1. How Next 15.5 sends server actions from a page

- **One at a time, per page.** Next's own guide: the client dispatches server actions one at a time and the second
  waits for the first; the server does not queue them (https://nextjs.org/docs/app/guides/server-actions).
- **The queue** (`client/components/app-router-instance.js`, 15.5): an action runs at once when nothing is pending,
  otherwise it is appended; the next starts only when the pending one resolves or rejects. **Re-read by the main
  session** in `node_modules/next/dist/client/components/` (15.5.29).
- **A fetch that never settles holds the page.** Every later server action, and every `router.refresh()` (the same
  queue), waits behind it. Only a navigation jumps the queue. A rejected fetch does not hold it.
  - Inference: a `Promise.race` time limit around an action frees its caller but not the queue.
- **No way to give an action up.** The action's `fetch` carries method, headers and body, and no `signal`
  (`router-reducer/reducers/server-action-reducer.js`). **Re-read by the main session.**
- No Next issue names "a hung action blocks the queue"; related: vercel/next.js#86055, #86662.

## 2. Reads and mutations

- Next's guide: server functions are designed for mutations, dispatched one at a time; for parallel or
  non-mutation reads, use a Route Handler or data fetching in Server Components
  (https://nextjs.org/docs/app/getting-started/mutating-data, https://nextjs.org/docs/app/guides/server-actions).
- Conclusion: a polled read belongs in a `GET` Route Handler that the page fetches with its own `AbortController`.

## 3. Why a send fails before it reaches the server

- The body limit (`serverActions.bodySizeLimit`, 2 MB here) is enforced by the server, so a body over it would
  still reach the Worker (https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions). Inference.
- `ERR_NETWORK_CHANGED` (a network path changed mid-request) and `ERR_NETWORK_IO_SUSPENDED` (after sleep) fail a
  request in the browser; secondary sources only.
- Browsers do not retry a `POST` by themselves (https://github.com/explainers-by-googlers/fetch-retry, a proposal).
- No primary report found of large multipart POSTs failing over HTTP/3 on Cloudflare: unconfirmed.

## 4. How resilient readers behave by default

- TanStack Query: three silent retries with exponential backoff (`min(1000 * 2 ** attempt, 30000)`), a refetch on
  window focus and on reconnect, and no retry of a mutation
  (https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults).
- SWR: exponential backoff, revalidate on focus and on reconnect, nothing while hidden or offline
  (https://swr.vercel.app/docs/api, https://swr.vercel.app/docs/error-handling).
- ky: retries `GET` and the other idempotent methods, never `POST`; a time limit per attempt
  (https://github.com/sindresorhus/ky).
- The pattern: a time limit per request; a growing, capped wait; never stop for good on a network failure; read at
  once when the page is seen or the network returns; stop only on an answer that lasts (signed out, gone, ended).

## 5. What Sentry sees

- A caught error that is not thrown again is never seen: call `captureException` for it
  (https://docs.sentry.io/platforms/javascript/guides/nextjs/usage/).
- The global handlers catch `onerror` and unhandled rejections only, so `.catch(() => null)` hides a failure.
- `captureException(error, context)` takes `level`, `tags`, `extra`, `contexts`, `user`, `fingerprint`, and these
  cannot be mixed with an event hint's keys (https://docs.sentry.io/platforms/javascript/apis/).
- The SDK's dedupe compares only with the previous event, so a page that keeps failing must quiet itself.

## 6. Repeating a POST safely

- An idempotency key or a unique constraint makes a repeat safe (IETF draft-ietf-httpapi-idempotency-key-header-09;
  Stripe, https://docs.stripe.com/api/idempotent_requests).
- Here: a publication is unique per clip and account (`publications_once`, `claimPublication`), and a repeat the
  server already took is answered "already there" (`pub.err.already`), so a send that got no answer can be sent again.

## What ADR-169 took from it

A run is read through `GET /api/clips/[run]`, never a server action; each read has a time limit and a failure is
read again after a growing wait, capped at a minute, and at once when the page is seen or the network returns. A
publish send that got no answer is sent again twice. A failure the page handles and a person feels is told to the
error tracker, once per kind in ten minutes.

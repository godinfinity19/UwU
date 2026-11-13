import { Writable } from 'node:stream'

import type { StreamCreator } from '@opennextjs/aws/types/open-next'
import type { Wrapper, WrapperHandler } from '@opennextjs/aws/types/overrides'
import type { OpenNextConfig } from '@opennextjs/cloudflare'

/**
 * The response wrapper of the app's Worker: OpenNext's `cloudflare-node` (@opennextjs/aws 4.1.12,
 * `overrides/wrappers/cloudflare-node.js`) with one change, the body of a streamed response.
 *
 * OpenNext's body enqueues each chunk the moment the server writes it and reports the write done, so
 * `res.write` never asks to wait and Next pulls a route's whole answer into the isolate as fast as its source
 * sends it. A clip of 77 to 90 MB from the engine, read by a slower browser, can take most of an isolate
 * whose limit is 128 MB, and an isolate past its limit ends with every request it was serving. Here the body
 * is a queue of about 1 MiB counted in bytes: the write that fills it is reported done only once the browser
 * has read the queue down, so everything behind it waits, down to the engine's connection. When the browser
 * goes away, the held write and every later one fail and the response is aborted, so the route stops instead
 * of waiting for a reader that is gone.
 *
 * The rest is OpenNext's, in its order: the platform's variables copied into `process.env`, the headers and
 * cookies, `Content-Encoding: identity` under `wrangler dev`, no body for 101, 204, 205 and 304, the handler
 * run under `waitUntil`. `stream-wrapper.test.ts` holds a digest of the original: when an upgrade changes
 * it, port the change here.
 */

/** The wrapper's name, as OpenNext logs it and as it can be found in the built Worker. */
export const WRAPPER_NAME = 'cloudflare-node-backpressure'

/**
 * How many bytes of a streamed body may wait for the browser before the server's writes wait too: enough
 * that a reader is never kept waiting by the server, little enough that a slow one costs the isolate nothing.
 */
export const BODY_HIGH_WATER_MARK = 1024 * 1024

/**
 * How many bytes the Node side itself buffers behind a held write before it asks the server to wait: Node's old
 * default, written here so every runtime holds the same (Node 22 raised its default to 64 KiB, Node 24 has 16).
 */
export const SINK_HIGH_WATER_MARK = 16 * 1024

/** Statuses whose response carries no body: what the server writes is dropped (OpenNext's list). */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])

type WriteCallback = (error?: Error | null) => void
type Prelude = Parameters<StreamCreator['writeHeaders']>[0]
/** What the platform hands the handler OpenNext's worker calls: only `waitUntil` is used. */
type WorkerContext = { waitUntil(promise: Promise<unknown>): void }

/** A response body and the Node stream the server writes it through. */
export type BodyChannel = { readonly body: ReadableStream<Uint8Array>; readonly sink: Writable }

/**
 * One response's body: what the server writes into `sink`, the browser reads from `body`, with at most
 * `highWaterMark` bytes between them. A write that leaves the queue full is reported done only when a read
 * makes room, which is what makes Node's pipes, and Next behind them, wait. When the reader cancels, `sink` is
 * destroyed, the write it held fails with the reason as its cause, and `onCancel` is told, to stop the response.
 */
export function createBodyChannel(onCancel: (reason: unknown) => void, highWaterMark = BODY_HIGH_WATER_MARK): BodyChannel {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let held: WriteCallback | null = null
  const release = (error?: Error): void => {
    const callback = held
    held = null
    callback?.(error)
  }

  const body = new ReadableStream<Uint8Array>(
    {
      start(streamController) {
        controller = streamController
      },
      pull() {
        release()
      },
      cancel(reason) {
        // destroyed first, so the failed write is not raised as the stream's error (the browser leaving is
        // not the server's failure), and so every later write fails as it arrives
        sink.destroy()
        release(new Error('The browser stopped reading the response', { cause: reason }))
        onCancel(reason)
      },
    },
    new ByteLengthQueuingStrategy({ highWaterMark }),
  )

  const sink = new Writable({
    highWaterMark: SINK_HIGH_WATER_MARK,
    write(chunk: Uint8Array, _encoding, callback) {
      try {
        controller.enqueue(chunk)
      } catch (error) {
        callback(error instanceof Error ? error : new Error(String(error)))
        return
      }
      if ((controller.desiredSize ?? 0) > 0) callback()
      else held = callback
    },
    final(callback) {
      controller.close()
      callback()
    },
    destroy(error, callback) {
      if (error) {
        controller.error(error)
      } else {
        try {
          controller.close()
        } catch {
          // already closed: by `final`, or by the reader's cancel
        }
      }
      callback(error)
    },
  })

  return { body, sink }
}

/**
 * The response for OpenNext's prelude, handed to `respond`, and the Writable the server writes its body into.
 * `Content-Encoding: identity` on localhost is OpenNext's workaround for partial prerendering under
 * `wrangler dev` (cloudflare/workers-sdk#8004).
 */
function openResponse(prelude: Prelude, onLocalhost: boolean, respond: (response: Response) => void, onCancel: (reason: unknown) => void): Writable {
  const { statusCode, cookies, headers } = prelude
  const responseHeaders = new Headers(headers)
  for (const cookie of cookies) responseHeaders.append('Set-Cookie', cookie)
  if (onLocalhost) responseHeaders.set('Content-Encoding', 'identity')

  if (NULL_BODY_STATUSES.has(statusCode)) {
    respond(new Response(null, { status: statusCode, headers: responseHeaders }))
    return new Writable({ write: (_chunk, _encoding, callback) => callback() })
  }
  const { body, sink } = createBodyChannel(onCancel)
  respond(new Response(body, { status: statusCode, headers: responseHeaders }))
  return sink
}

const wrapper: WrapperHandler =
  async (handler, converter) =>
  async (request: Request, env: Record<string, unknown>, ctx: WorkerContext, abortSignal?: AbortSignal): Promise<Response> => {
    globalThis.process = process
    // applied to the existing object rather than replacing it, as Cloudflare suggests
    for (const [key, value] of Object.entries(env)) {
      // nosemgrep: no-raw-process-env — a write, not a read: the platform's variables handed to the app exactly as OpenNext's wrapper does (ADR-106); lib/env.ts reads them from here
      if (typeof value === 'string') process.env[key] = value
    }
    const internalEvent = await converter.convertFrom(request)
    const url = new URL(request.url)
    const { promise: response, resolve: respond } = Promise.withResolvers<Response>()
    // the response is still aborted with the request (so `request.signal` works in route handlers), and now
    // also when the browser stops reading its body
    const bodyCancelled = new AbortController()
    const streamCreator: StreamCreator = {
      writeHeaders: (prelude) => openResponse(prelude, url.hostname === 'localhost', respond, (reason) => bodyCancelled.abort(reason)),
      abortSignal: abortSignal ? AbortSignal.any([abortSignal, bodyCancelled.signal]) : bodyCancelled.signal,
      // nothing needs the chunks once they are in the body
      retainChunks: false,
    }
    ctx.waitUntil(handler(internalEvent, { streamCreator, waitUntil: ctx.waitUntil.bind(ctx) }))
    return response
  }

/** The wrapper `open-next.config.ts` gives the default server function, through `withBackpressure`. */
export const backpressureWrapper: Wrapper = { wrapper, name: WRAPPER_NAME, supportStreaming: true }

/**
 * `config` with its default server function answering through `backpressureWrapper`. A wrapper given as a
 * module, not by name, asks two more things of the configuration: its `node:stream` import stays the
 * runtime's own when the configuration is bundled for the edge, as `node:crypto` already does, and
 * Cloudflare's check, which knows the default wrapper only by its name, warns instead of stopping the build.
 * `stream-wrapper.test.ts` runs that check on everything else.
 */
export function withBackpressure(config: OpenNextConfig): OpenNextConfig {
  return {
    ...config,
    default: { ...config.default, override: { ...config.default.override, wrapper: () => backpressureWrapper } },
    edgeExternals: [...(config.edgeExternals ?? []), 'node:stream'],
    cloudflare: { ...config.cloudflare, dangerousDisableConfigValidation: true },
  }
}

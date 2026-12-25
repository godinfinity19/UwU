import { ClipEndedEarly, type ClipBytes } from './clip-bytes'

/**
 * ── A clip on the wire at the length it was said to have, in both homes of the app ──
 *
 * An upload declares its clip's length, and so does an answer that hands a clip on. A Worker sends a stream with a
 * `Content-Length` only through its own `FixedLengthStream`, which also refuses a stream of any other length. Node has no
 * such class: there the length is said in a header and the stream is held to it here, because Node's `fetch` waits for
 * ever on a stream that goes on past the length it declared (seen on Node 22.24).
 */

type FixedLengthStreamConstructor = new (length: number) => TransformStream<Uint8Array, Uint8Array>

/** The class a Worker reads a stream's length from; Node has none. */
const workerStream = (): FixedLengthStreamConstructor | undefined =>
  (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream

/** The clip's stream went on after the length it declared: the engine's fault, as one that ends early is. */
export class ClipWentOn extends Error {
  constructor() {
    super('The clip went on past its declared length.')
    this.name = 'ClipWentOn'
  }
}

/**
 * The clip read as it is asked for and held to its length: a stream that ends before it or goes on after it fails, and
 * the engine's stream is let go of when its reader leaves.
 */
function heldTo({ body, length }: ClipBytes): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let left = length
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const { done, value } = await reader.read()
        if (done) {
          if (left > 0) throw new ClipEndedEarly()
          controller.close()
          return
        }
        left -= value.byteLength
        if (left < 0) {
          await reader.cancel().catch(() => undefined)
          throw new ClipWentOn()
        }
        controller.enqueue(value)
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  )
}

/** The clip as a body of exactly its length, streamed and never held whole. */
export function sized(clip: ClipBytes): ReadableStream<Uint8Array> {
  const Fixed = workerStream()
  return Fixed ? clip.body.pipeThrough(new Fixed(clip.length)) : heldTo(clip)
}

/** What an upload's request says beside its body. */
export type UploadRequest = Omit<RequestInit, 'body' | 'headers'> & {
  readonly headers: Readonly<Record<string, string>>
}

/**
 * A request that carries the clip at its declared length. Off a Worker the length has to be a header of the request, or
 * the clip would leave in chunks of no known total, which Google, Vimeo, Meta and Pinterest's bucket refuse.
 */
export function carrying(clip: ClipBytes, request: UploadRequest): RequestInit {
  const said: Record<string, string> = workerStream()
    ? {}
    : { 'content-length': String(clip.length) }
  const init: RequestInit & { duplex: 'half' } = {
    ...request,
    headers: { ...request.headers, ...said },
    body: sized(clip),
    duplex: 'half',
  }
  return init
}

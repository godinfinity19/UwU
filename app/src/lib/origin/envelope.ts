/**
 * The patience envelope: how an answer that takes longer than Cloudflare waits for one still arrives.
 * Our server's front begins a plain 200 while the app is still at work, says every few seconds that it
 * is alive, and then sends the app's real answer inside: its status and headers, its body, and an end.
 * The Worker opens it, so the asker sees the real answer and never the envelope.
 *
 * The answer is a list of frames: one byte for the kind, four for the length, then that many bytes. The
 * end is a frame of its own, so a connection that drops is never taken for the end of a body.
 *
 * Framework-free: the Worker's entry and our server's front bundle it.
 */
import { within } from '../net/within'

/** What the envelope travels as: a type no proxy on the way holds back to gather it. */
export const ENVELOPE_TYPE = 'text/event-stream'

/** The most a head may weigh: every header of the app's answer, its cookies among them. */
export const HEAD_MAX = 256 * 1024
/** The most of a body in one frame; a longer piece is sent as several. */
export const BODY_FRAME_MAX = 1024 * 1024

const PREFIX_BYTES = 5
const KIND = { alive: 0, head: 1, body: 2, end: 3 } as const

/** The app's answer as the envelope carries it. A header sent twice (a cookie) is there twice. */
export interface EnvelopeHead {
  readonly status: number
  readonly headers: readonly (readonly [string, string])[]
}

function prefix(kind: number, length: number): Uint8Array {
  const bytes = new Uint8Array(PREFIX_BYTES)
  bytes[0] = kind
  new DataView(bytes.buffer).setUint32(1, length)
  return bytes
}

/** Said while the app is still at work. */
export const ALIVE: Uint8Array = prefix(KIND.alive, 0)
/** Said once the app's whole answer has been sent. */
export const END: Uint8Array = prefix(KIND.end, 0)

function join(first: Uint8Array, second: Uint8Array): Uint8Array {
  const both = new Uint8Array(first.length + second.length)
  both.set(first)
  both.set(second, first.length)
  return both
}

export function headFrame(head: EnvelopeHead): Uint8Array {
  const payload = new TextEncoder().encode(JSON.stringify(head))
  return join(prefix(KIND.head, payload.length), payload)
}

/** A piece of the body, as what to write one after the other: the piece itself is not copied. */
export function bodyFrames(piece: Uint8Array): Uint8Array[] {
  const parts: Uint8Array[] = []
  for (let from = 0; from < piece.length; from += BODY_FRAME_MAX) {
    const part = piece.subarray(from, from + BODY_FRAME_MAX)
    parts.push(prefix(KIND.body, part.length), part)
  }
  return parts
}

type Frame = { readonly kind: number; readonly payload: Uint8Array }

const LARGEST: Readonly<Record<number, number>> = {
  [KIND.alive]: 0,
  [KIND.head]: HEAD_MAX,
  [KIND.body]: BODY_FRAME_MAX,
  [KIND.end]: 0,
}

/** The frames of an envelope one at a time, whatever pieces the network cut it into. */
function readFrames(envelope: ReadableStream<Uint8Array>, silenceMs: number) {
  const reader = envelope.getReader()
  let held: Uint8Array = new Uint8Array(0)

  async function take(length: number): Promise<Uint8Array> {
    while (held.length < length) {
      const { done, value } = await within(silenceMs, () => reader.read()).catch(
        (cause: unknown) => {
          const isSilence = cause instanceof Error && cause.name === 'AbortError'
          throw isSilence
            ? new Error(`the envelope fell silent for ${silenceMs / 1000} s`, { cause })
            : cause
        },
      )
      if (done) throw new Error('the envelope ended before it was whole')
      held = held.length === 0 ? value : join(held, value)
    }
    const taken = held.subarray(0, length)
    held = held.subarray(length)
    return taken
  }

  return {
    async next(): Promise<Frame> {
      const start = await take(PREFIX_BYTES)
      const kind = start[0] as number
      const length = new DataView(start.buffer, start.byteOffset).getUint32(1)
      const largest = LARGEST[kind]
      if (largest === undefined) throw new Error('the envelope holds an unknown frame')
      if (length > largest) throw new Error('the envelope holds a frame too large to be ours')
      return { kind, payload: await take(length) }
    },
    /** Lets the connection go. One that broke is gone already, and what broke it is the error to tell. */
    leave: (reason: unknown): Promise<void> => reader.cancel(reason).catch(() => undefined),
  }
}

type Frames = ReturnType<typeof readFrames>

const isPair = (value: unknown): value is readonly [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string')

/** A status an app can answer with: 1xx is never a final one. */
const isFinalStatus = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 200 && (value as number) <= 599

function parseHead(payload: Uint8Array): EnvelopeHead {
  let said: unknown
  try {
    said = JSON.parse(new TextDecoder().decode(payload))
  } catch (cause) {
    throw new Error('the envelope holds no head that can be read', { cause })
  }
  const { status, headers } = (said ?? {}) as Partial<Record<'status' | 'headers', unknown>>
  if (!isFinalStatus(status) || !Array.isArray(headers) || !headers.every(isPair)) {
    throw new Error('the envelope holds no head that can be read')
  }
  return { status, headers }
}

/** The next frame that says something: a heartbeat only shows that the other end is there. */
async function nextWord(frames: Frames, expected: readonly number[]): Promise<Frame> {
  let frame = await frames.next()
  while (frame.kind === KIND.alive) frame = await frames.next()
  if (!expected.includes(frame.kind)) throw new Error('the envelope holds an unknown frame here')
  return frame
}

/** The body as the asker reads it: one frame a read, and an error for all but a whole one. */
function bodyOf(frames: Frames): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const { kind, payload } = await nextWord(frames, [KIND.body, KIND.end])
          if (kind === KIND.body) return controller.enqueue(payload)
          controller.close()
          await frames.leave('read to its end')
        } catch (error) {
          controller.error(error)
          await frames.leave(error)
        }
      },
      cancel: (reason) => frames.leave(reason),
    },
    { highWaterMark: 0 },
  )
}

/**
 * The app's answer out of its envelope. Rejects when it breaks, or says nothing for `silenceMs`, before the
 * answer began; after that the same makes reading the body fail, so half of one is never taken for the whole.
 */
export async function openEnvelope(
  envelope: ReadableStream<Uint8Array>,
  { silenceMs }: { readonly silenceMs: number },
): Promise<EnvelopeHead & { readonly body: ReadableStream<Uint8Array> }> {
  const frames = readFrames(envelope, silenceMs)
  try {
    const { payload } = await nextWord(frames, [KIND.head])
    return { ...parseHead(payload), body: bodyOf(frames) }
  } catch (error) {
    await frames.leave(error)
    throw error
  }
}

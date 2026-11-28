import { isFailure, type Failure } from '@/lib/action-result'
import { askForClip, clipTypeOf, type ClipFile } from '@/lib/templates/content-repost/engine'

import { session } from '@/app/(dashboard)/engines/access'
import { filesRunOf, findClipsRun, openDoor } from '@/app/(dashboard)/workflows/clips-access'

/**
 * One clip of a content-repost run, its poster, or its small copy, for a member of the run's organisation:
 * watched in the page, or saved with `?download=1`. The bytes come from the engine's clip door (`askForClip`)
 * and go on as a stream, never held here. Nothing the engine said of the file is passed on but its length: the
 * type is the one the name says, so an engine (an address someone typed) cannot have this origin serve a page.
 *
 * The one file held whole is a small copy. A player asks for a video in parts (`Range`), and one on an iPhone
 * plays nothing it cannot ask for that way; the engine's door hands out whole files only. A small copy is a few
 * megabytes, so the part is cut from it here; one the engine gave no length for (n8n 2.x gives none, ISSUES
 * BUG-30) is read whole first, up to `MAX_HELD_BYTES`, to learn it. The clip itself (60 MB and more) is never
 * held: whatever part of it is asked for, it is answered whole, as a stream.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'

/** A clip's small copy, the one a page plays (`runs.py` `OUT_FILE`). */
const SMALL_COPY = /-preview\.mp4$/
/** The largest small copy held to cut a part from: ninety seconds at its ceiling of 1.3 Mbit/s is under 15 MB. */
const MAX_HELD_BYTES = 20 * 1024 * 1024

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

/** What a refusal on the way to the engine answers: too many calls, an address that stopped passing, or nothing to serve. */
function refusedWith(failure: Failure): number {
  if (failure.key === 'err.signIn') return 401
  if (failure.key === 'eng.err.tooMany') return 429
  if (failure.key === 'err.unexpected') return 503
  return failure.key.startsWith('url.refused.') ? 502 : 404
}

/** A part of a file, both ends counted. */
type Part = { readonly start: number; readonly end: number }

/**
 * The part of a file of `length` bytes a `Range` header asks for. `whole` when there is no header, when it
 * names several parts, or when it cannot be read: such a header is ignored (RFC 9110, 14.2). Null when the
 * part lies past the file's end, which is answered 416.
 */
function partOf(header: string | null, length: number): Part | 'whole' | null {
  const found = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header?.trim() ?? '')
  const first = found?.[1] ?? ''
  const last = found?.[2] ?? ''
  if (!found || (first === '' && last === '')) return 'whole'
  if (first === '') {
    // the file's last so many bytes
    const count = Number(last)
    return count === 0 || length === 0 ? null : { start: Math.max(0, length - count), end: length - 1 }
  }
  const start = Number(first)
  if (last !== '' && Number(last) < start) return 'whole'
  if (start >= length) return null
  return { start, end: last === '' ? length - 1 : Math.min(Number(last), length - 1) }
}

/** The whole of a file of `length` bytes, read no further than that; null when it is not that length. */
async function held(body: ReadableStream<Uint8Array>, length: number): Promise<Uint8Array | null> {
  const bytes = new Uint8Array(length)
  const reader = body.getReader()
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return size === length ? bytes : null
      if (size + value.byteLength > length) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      bytes.set(value, size)
      size += value.byteLength
    }
  } catch {
    return null
  }
}

/**
 * A small copy the engine gave no length for, read whole while it is no larger than `MAX_HELD_BYTES`, so its parts
 * can be answered. One that turns out larger goes on as one stream of what was read and what follows. Null when the
 * engine's stream failed.
 */
async function readSmallCopy(
  body: ReadableStream<Uint8Array>,
): Promise<{ readonly bytes: Uint8Array } | { readonly rest: ReadableStream<Uint8Array> } | null> {
  const reader = body.getReader()
  const read: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return { bytes: joined(read, size) }
      read.push(value)
      size += value.byteLength
      if (size > MAX_HELD_BYTES) return { rest: resumed(read, reader) }
    }
  } catch {
    return null
  }
}

/** Pieces of a file laid end to end, `size` bytes in all. */
function joined(pieces: readonly Uint8Array[], size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    bytes.set(piece, at)
    at += piece.byteLength
  }
  return bytes
}

/** What was read of a stream, then the rest of it, as one stream; the source is let go of when this one is. */
function resumed(read: Uint8Array[], reader: ReadableStreamDefaultReader<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = read.shift()
      if (next) {
        controller.enqueue(next)
        return
      }
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
}

/** A part asked for past a file's end: 416, naming the file's length. */
function pastTheEnd(length: number, headers: Headers): Response {
  headers.set('Content-Range', `bytes */${length}`)
  return new Response(null, { status: 416, headers })
}

/** A small copy held whole, answered whole or in the one part asked for, so a player can ask for any part of it. */
function answerHeld(bytes: Uint8Array, part: Part | 'whole' | null, headers: Headers): Response {
  headers.set('Accept-Ranges', 'bytes')
  if (part === 'whole') {
    headers.set('Content-Length', String(bytes.byteLength))
    return new Response(bytes, { status: 200, headers })
  }
  if (part === null) return pastTheEnd(bytes.byteLength, headers)
  headers.set('Content-Range', `bytes ${part.start}-${part.end}/${bytes.byteLength}`)
  headers.set('Content-Length', String(part.end - part.start + 1))
  return new Response(bytes.subarray(part.start, part.end + 1), { status: 206, headers })
}

/** A small copy the engine gave no length for (n8n 2.x gives none): learnt by reading it, then answered in parts. */
async function answerUnsized(body: ReadableStream<Uint8Array>, range: string | null, headers: Headers): Promise<Response> {
  const read = await readSmallCopy(body)
  if (!read) return answer(502)
  if ('rest' in read) return new Response(read.rest, { status: 200, headers })
  return answerHeld(read.bytes, partOf(range, read.bytes.byteLength), headers)
}

/**
 * The file the engine handed over, answered: a small copy whole or in the part asked for (held, and read first when
 * the engine gave no length), anything else whole, as a stream, with the length the engine gave if it gave one.
 */
async function answerFile(file: ClipFile, small: boolean, range: string | null, headers: Headers): Promise<Response> {
  const { body, length } = file
  if (small && length === null) return answerUnsized(body, range, headers)

  // the engine gave a length: a small copy within the ceiling is answered in parts, anything else whole
  const heldLength = small && length !== null && length <= MAX_HELD_BYTES ? length : null
  const part = heldLength === null ? 'whole' : partOf(range, heldLength)
  if (heldLength !== null) headers.set('Accept-Ranges', 'bytes')

  if (heldLength === null || part === 'whole') {
    if (length !== null) headers.set('Content-Length', String(length))
    return new Response(body, { status: 200, headers })
  }
  if (part === null) {
    await body.cancel().catch(() => undefined)
    return pastTheEnd(heldLength, headers)
  }
  const bytes = await held(body, heldLength)
  return bytes ? answerHeld(bytes, part, headers) : answer(502)
}

export async function GET(request: Request, { params }: { params: Promise<{ run: string; name: string }> }): Promise<Response> {
  const { run, name } = await params
  const type = clipTypeOf(name)
  if (!type) return answer(404)

  const s = await session()
  if (isFailure(s)) return answer(refusedWith(s))

  const found = await findClipsRun(s, run)
  if (isFailure(found)) return answer(refusedWith(found))

  const opened = await openDoor(s, found.connection_id)
  if (isFailure(opened)) return answer(refusedWith(opened))

  // a stories run whose hook lines were burned hands out its burned stories, under the same names (ADR-141 #3)
  const clip = await askForClip(opened.door, await filesRunOf(s, found), name)
  if (!clip.ok) return answer(clip.error.kind === 'rejected' && clip.error.status === 404 ? 404 : 502)

  const headers = new Headers({ 'Content-Type': type, 'Cache-Control': NO_STORE })
  if (new URL(request.url).searchParams.get('download') === '1') headers.set('Content-Disposition', `attachment; filename="${name}"`)
  return answerFile(clip.value, SMALL_COPY.test(name), request.headers.get('range'), headers)
}

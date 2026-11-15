import type { Failure } from '@/lib/action-result'
import { askForClip, clipTypeOf } from '@/lib/templates/content-repost/engine'

import { isFailure, session } from '@/app/(dashboard)/engines/access'
import { findClipsRun, openDoor } from '@/app/(dashboard)/workflows/clips-access'

/**
 * One clip of a content-repost run, its poster, or its small copy, for a member of the run's organisation:
 * watched in the page, or saved with `?download=1`. The bytes come from the engine's clip door (`askForClip`)
 * and go on as a stream, never held here. Nothing the engine said of the file is passed on but its length: the
 * type is the one the name says, so an engine (an address someone typed) cannot have this origin serve a page.
 *
 * The one file held whole is a small copy asked for in part. A player asks for a video in parts (`Range`), and
 * one on an iPhone plays nothing it cannot ask for that way; the engine's door hands out whole files only. A
 * small copy is a few megabytes, so the part is cut from it here. The clip itself (60 MB and more) is never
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

  const clip = await askForClip(opened.door, found.engine_run_id, name)
  if (!clip.ok) return answer(clip.error.kind === 'rejected' && clip.error.status === 404 ? 404 : 502)

  const { body, length } = clip.value
  const headers = new Headers({ 'Content-Type': type, 'Cache-Control': NO_STORE })
  if (new URL(request.url).searchParams.get('download') === '1') headers.set('Content-Disposition', `attachment; filename="${name}"`)

  // only a small copy of a known, small length is answered in parts
  const heldLength = SMALL_COPY.test(name) && length !== null && length <= MAX_HELD_BYTES ? length : null
  const part = heldLength === null ? 'whole' : partOf(request.headers.get('range'), heldLength)
  if (heldLength !== null) headers.set('Accept-Ranges', 'bytes')

  if (heldLength === null || part === 'whole') {
    if (length !== null) headers.set('Content-Length', String(length))
    return new Response(body, { status: 200, headers })
  }
  if (part === null) {
    await body.cancel().catch(() => undefined)
    headers.set('Content-Range', `bytes */${heldLength}`)
    return new Response(null, { status: 416, headers })
  }
  const bytes = await held(body, heldLength)
  if (!bytes) return answer(502)
  headers.set('Content-Range', `bytes ${part.start}-${part.end}/${heldLength}`)
  headers.set('Content-Length', String(part.end - part.start + 1))
  return new Response(bytes.subarray(part.start, part.end + 1), { status: 206, headers })
}

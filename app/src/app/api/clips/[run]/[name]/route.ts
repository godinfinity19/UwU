import { isFailure, type Failure } from '@/lib/action-result'
import { partOf, partOfStream } from '@/lib/net/byte-range'
import { measured } from '@/lib/net/mp4-length'
import { sized } from '@/lib/publishing/sized-body'
import { askForClip, clipTypeOf, type ClipFile } from '@/lib/templates/content-repost/engine'
import { CLIP_NUMBER_PATTERN } from '@/lib/templates/content-repost/limits'
import type { WorkflowRunRow } from '@/types/db'

import { paced, pacedFiles } from '@/lib/engines/access'
import { session } from '@/lib/org/session'
import { filesRunOf, findClipsRun, openDoor } from '@/app/(dashboard)/workflows/clips-access'

/**
 * One clip of a content-repost run, its poster, or its small copy, for a member of the run's organisation:
 * watched in the page, or saved with `?download=1`. The bytes come from the engine's clip door (`askForClip`)
 * and go on as a stream, never held here. Nothing the engine said of the file is passed on but its length: the
 * type is the one the name says, so an engine (an address someone typed) cannot have this origin serve a page.
 *
 * A small copy is the one file answered in parts. A player asks for a video in parts (`Range`), and one on an iPhone
 * plays nothing it cannot ask for that way; the engine's door hands out whole files only, so the part is relayed out
 * of the whole one. An answer in parts names the file's length, which n8n 2.x never gives (ISSUES BUG-30): it is
 * learnt from the file's own first bytes (`measured`), so a clip begins to play without waiting for its end. The clip
 * itself (60 MB and more) is answered whole, whatever part of it is asked for.
 *
 * What a gallery shows (a poster, a small copy) the person's own browser keeps for a day, so going back to a moment
 * of a clip or to a gallery costs the engine nothing (W-202): each asking is a whole reading of the file at the
 * engine. It is kept only under the address that names the run whose files these are (`?v=`, `clipFiles`), a run that
 * has ended and whose files never change. No copy is kept anywhere of ours.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'
const KEPT_A_DAY = 'private, max-age=86400, immutable'

/** The clip itself, as it is published and downloaded: every other file of a run is one its gallery shows. */
const WHOLE_CLIP = new RegExp(`^clip-${CLIP_NUMBER_PATTERN}\\.mp4$`)
/** A clip's small copy, the one a page plays (`runs.py` `OUT_FILE`). */
const SMALL_COPY = /-preview\.mp4$/

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

/** What a refusal on the way to the engine answers: too many calls, an address that stopped passing, or nothing to serve. */
function refusedWith(failure: Failure): number {
  if (failure.key === 'err.signIn') return 401
  if (failure.key === 'eng.err.tooMany') return 429
  if (failure.key === 'err.unexpected') return 503
  return failure.key.startsWith('url.refused.') ? 502 : 404
}

/**
 * The validator of a file the browser may keep, or null for one it may not. Strong, since a browser joins the parts
 * of a file it holds under no other kind (RFC 9110, 13.1.5): the run and the name say every byte.
 */
function keptUnder(files: Pick<WorkflowRunRow, 'id' | 'status'>, name: string, version: string | null): string | null {
  const isNamed = version === files.id && files.status === 'succeeded'
  return isNamed && !WHOLE_CLIP.test(name) ? `"${files.id}/${name}"` : null
}

/** Whether the browser's `If-None-Match` names `tag`, weakly compared as that header is (RFC 9110, 13.1.2). */
const isHeld = (header: string | null, tag: string): boolean => (header ?? '').split(',').some((held) => held.trim().replace(/^W\//, '') === tag)

/**
 * A clip's small copy, whole or in the one part asked for, so a player can ask for any part of it: relayed from the
 * engine's stream as the player reads it, never held. One whose length nobody could say goes on whole.
 */
async function answerSmallCopy(file: ClipFile, range: string | null, headers: Headers): Promise<Response> {
  const copy = file.length === null ? await measured(file.body) : file
  if (!copy || copy.length === 0) return answer(502)
  if (copy.length === null) return new Response(copy.body, { status: 200, headers })

  const asked = partOf(range, copy.length)
  if (asked === null) {
    await copy.body.cancel().catch(() => undefined)
    return new Response(null, { status: 416, headers: { 'Cache-Control': NO_STORE, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes */${copy.length}` } })
  }
  const part = asked === 'whole' ? { start: 0, end: copy.length - 1 } : asked
  const length = part.end - part.start + 1
  headers.set('Accept-Ranges', 'bytes')
  headers.set('Content-Length', String(length))
  if (asked !== 'whole') headers.set('Content-Range', `bytes ${part.start}-${part.end}/${copy.length}`)
  return new Response(sized({ body: partOfStream(copy.body, part), length }), { status: asked === 'whole' ? 200 : 206, headers })
}

/** Any other file of a run: whole, as a stream, with the length the engine gave if it gave one. */
function answerWhole({ body, length }: ClipFile, headers: Headers): Response {
  if (length !== null) headers.set('Content-Length', String(length))
  return new Response(body, { status: 200, headers })
}

export async function GET(request: Request, { params }: { params: Promise<{ run: string; name: string }> }): Promise<Response> {
  const { run, name } = await params
  const type = clipTypeOf(name)
  if (!type) return answer(404)

  const s = await session()
  if (isFailure(s)) return answer(refusedWith(s))

  const found = await findClipsRun(s, run)
  if (isFailure(found)) return answer(refusedWith(found))

  // a run whose hook lines were burned hands out its burned files, under the same names (ADR-141 #3, ADR-152)
  const [files, opened] = await Promise.all([filesRunOf(s, found), openDoor(s, found.connection_id, WHOLE_CLIP.test(name) ? paced : pacedFiles)])
  const asked = new URL(request.url).searchParams
  const tag = keptUnder(files, name, asked.get('v'))
  const keeping: Record<string, string> = tag ? { 'Cache-Control': KEPT_A_DAY, ETag: tag } : { 'Cache-Control': NO_STORE }
  if (tag && isHeld(request.headers.get('if-none-match'), tag)) return new Response(null, { status: 304, headers: keeping })

  if (isFailure(opened)) return answer(refusedWith(opened))

  const clip = await askForClip(opened.door, files.engine_run_id, name)
  if (!clip.ok) return answer(clip.error.kind === 'rejected' && clip.error.status === 404 ? 404 : 502)

  const headers = new Headers({ 'Content-Type': type, ...keeping })
  if (asked.get('download') === '1') headers.set('Content-Disposition', `attachment; filename="${name}"`)
  // a part of another file than the one the browser holds is no part of this one (RFC 9110, 13.1.5)
  const heldTag = request.headers.get('if-range')
  const range = heldTag === null || heldTag === tag ? request.headers.get('range') : null
  return SMALL_COPY.test(name) ? answerSmallCopy(clip.value, range, headers) : answerWhole(clip.value, headers)
}

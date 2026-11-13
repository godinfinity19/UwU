import type { Failure } from '@/lib/action-result'
import { askForClip, clipTypeOf } from '@/lib/templates/content-repost/engine'

import { isFailure, session } from '@/app/(dashboard)/engines/access'
import { findClipsRun, openDoor } from '@/app/(dashboard)/workflows/clips-access'

/**
 * One clip of a content-repost run, or its poster, for a member of the run's organisation: watched in the
 * page, or saved with `?download=1`. The bytes come from the engine's clip door (`askForClip`) and go on as
 * a stream, never held here. Nothing the engine said of the file is passed on but its length: the type is
 * the one the name says, so an engine (an address someone typed) cannot have this origin serve a page.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

/** What a refusal on the way to the engine answers: too many calls, an address that stopped passing, or nothing to serve. */
function refusedWith(failure: Failure): number {
  if (failure.key === 'err.signIn') return 401
  if (failure.key === 'eng.err.tooMany') return 429
  if (failure.key === 'err.unexpected') return 503
  return failure.key.startsWith('url.refused.') ? 502 : 404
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

  const headers = new Headers({ 'Content-Type': type, 'Cache-Control': NO_STORE })
  if (clip.value.length !== null) headers.set('Content-Length', String(clip.value.length))
  if (new URL(request.url).searchParams.get('download') === '1') headers.set('Content-Disposition', `attachment; filename="${name}"`)
  return new Response(clip.value.body, { status: 200, headers })
}

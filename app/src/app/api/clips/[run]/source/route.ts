import { isFailure, type Failure } from '@/lib/action-result'
import type { EngineError } from '@/lib/engines/port'
import { publishLive } from '@/lib/live/publish'
import { readCappedBytes } from '@/lib/net/capped-body'
import { isFromOwnPage } from '@/lib/net/own-page'
import { reportServerTrouble } from '@/lib/observability/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { readRunRequest, type RunRequest } from '@/lib/templates/content-repost/request'
import { askAboutSource, sendStretch } from '@/lib/templates/content-repost/source-door'
import { isStretchOf, STRETCH_MAX_BYTES, type SourceReceived } from '@/lib/templates/content-repost/source-file'

import { pacedUpload } from '@/lib/engines/access'
import { session } from '@/lib/org/session'
import { findClipsRun, openDoor, type Opened } from '@/app/(dashboard)/workflows/clips-access'
import { isEnded } from '@/app/(dashboard)/workflows/clips-model'

/**
 * A run's own file, sent by its owner in stretches (ADR-173, YT-4): `POST ?offset=&total=` with a stretch's bytes as
 * the body, and `GET` for how much came in, where an upload that was cut goes on. Only for the dashboard's own page,
 * a member who may start runs, and a run of their organisation whose video YouTube said the chosen channel owns
 * (`request.owner`), while it works. A stretch is read whole (8 MiB at most) and handed to the engine's door as its bytes; nothing the
 * engine said is passed on but the numbers. Each stretch is paced on its own (`pacedUpload`), not as an engine call.
 * A run started on a file takes only an upload of its size, and none where the server holds the video already; once
 * the engine says the file is whole, the run's request says so too (`fileWhole`).
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'
const WHOLE_NUMBER = /^\d{1,15}$/

const answer = (status: number, body?: object): Response =>
  body === undefined
    ? new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })
    : Response.json(body, { status, headers: { 'Cache-Control': NO_STORE } })

/** What a refusal on the way to the engine answers. */
function refusedWith(failure: Failure): number {
  if (failure.key === 'err.signIn') return 401
  if (failure.key === 'err.forbidden') return 403
  if (failure.key === 'eng.err.tooMany') return 429
  if (failure.key === 'err.unexpected') return 503
  return failure.key.startsWith('url.refused.') ? 502 : 404
}

/** What the engine's refusal of a stretch answers: the media service's own reason where the page acts on it. */
function engineRefusal(error: EngineError): number {
  if (error.kind !== 'rejected') return 502
  return [400, 404, 409, 413, 507].includes(error.status) ? error.status : 502
}

/**
 * The log's line for a stretch that did not go in, and the tracker's word where the person will feel it: a conflict is
 * the page's own way to find where the run stands, and is told to no one; no room is the server's owner's to fix.
 */
function tellRefused(error: EngineError, line: string): void {
  if (error.kind === 'rejected' && error.status === 409) return console.warn(line)
  const status = error.kind === 'rejected' ? String(error.status) : ''
  reportServerTrouble('source.stretch', line, status === '507' ? 'warning' : 'error', status ? { kind: error.kind, status } : { kind: error.kind })
}

/** A run that waits for a file: its door, the engine's id for it, and its own row as it was asked. */
type OpenRun = {
  readonly opened: Opened
  readonly runId: string
  readonly orgId: string
  readonly rowId: string
  readonly request: RunRequest
}

/** The run's door, for a run of the caller's organisation that waits for its owner's file; or the status that refuses. */
async function openRun(runParam: string): Promise<OpenRun | number> {
  const s = await session('workflows.manage')
  if (isFailure(s)) return refusedWith(s)
  const run = await findClipsRun(s, runParam)
  if (isFailure(run)) return refusedWith(run)
  const request = readRunRequest(run.request)
  if (!request?.owner) return 404
  if (isEnded(run.status)) return 409
  const opened = await openDoor(s, run.connection_id, pacedUpload)
  return isFailure(opened) ? refusedWith(opened) : { opened, runId: run.engine_run_id, orgId: s.orgId, rowId: run.id, request }
}

/**
 * Keep with the run that the engine holds its whole file, the first time it says so, and tell the pages. A write that
 * fails is told and changes no answer: the file is in, and the next question tries again. Only while the run
 * still keeps its owner record: a Disconnect may have forgotten it since this request read the run
 * (`publishing/accounts.ts`), and what was forgotten is not written back.
 */
async function keepWhole(run: OpenRun, received: SourceReceived): Promise<void> {
  if (!received.complete || run.request.fileWhole) return
  const db = createSupabaseAdminClient()
  const { error } = await db
    .from('workflow_runs')
    .update({ request: { ...run.request, fileWhole: true } })
    .eq('org_id', run.orgId)
    .eq('id', run.rowId)
    .not('request->>owner', 'is', null)
  if (error) {
    reportServerTrouble('source.whole', `[source] run ${run.runId}: the file is whole but the run could not keep it (${error.code ?? ''} ${error.message})`, 'error')
    return
  }
  await publishLive(run.orgId, 'runs')
}

/** The stretch a request names: one offset and one size, each a whole number, and nothing else in its query. */
function stretchOf(request: Request): { readonly offset: number; readonly total: number } | null {
  const query = new URL(request.url).searchParams
  const offset = query.getAll('offset')
  const total = query.getAll('total')
  if (offset.length !== 1 || total.length !== 1 || [...query.keys()].length !== 2) return null
  if (!WHOLE_NUMBER.test(offset[0] ?? '') || !WHOLE_NUMBER.test(total[0] ?? '')) return null
  return { offset: Number(offset[0]), total: Number(total[0]) }
}

export async function POST(request: Request, { params }: { params: Promise<{ run: string }> }): Promise<Response> {
  if (!isFromOwnPage(request)) return answer(403)
  const length = request.headers.get('content-length') ?? ''
  if (!WHOLE_NUMBER.test(length)) return answer(411)
  if (Number(length) > STRETCH_MAX_BYTES) return answer(413)
  const stretch = stretchOf(request)
  if (!stretch || !isStretchOf(stretch.total, stretch.offset, Number(length))) return answer(400)

  const reached = await openRun((await params).run)
  if (typeof reached === 'number') return answer(reached)
  // no upload where the server holds the video already or Google hands it over, and none of another size than the file
  // the run was started on
  const { ready, fromGoogle, file } = reached.request
  if (ready || fromGoogle || (file && stretch.total !== file.sizeBytes)) return answer(400)
  const bytes = await readCappedBytes(request, STRETCH_MAX_BYTES)
  if (!bytes || bytes.byteLength !== Number(length)) return answer(400)

  const sent = await sendStretch(reached.opened.door, reached.runId, stretch.offset, stretch.total, bytes)
  if (!sent.ok) {
    tellRefused(sent.error, `[source] run ${reached.runId}: a stretch at ${stretch.offset} of ${stretch.total} was refused (${sent.error.kind})`)
    return answer(engineRefusal(sent.error))
  }
  await keepWhole(reached, sent.value)
  return answer(200, sent.value)
}

export async function GET(request: Request, { params }: { params: Promise<{ run: string }> }): Promise<Response> {
  if (!isFromOwnPage(request)) return answer(403)
  const reached = await openRun((await params).run)
  if (typeof reached === 'number') return answer(reached)
  const asked = await askAboutSource(reached.opened.door, reached.runId)
  if (asked.ok) {
    await keepWhole(reached, asked.value)
    return answer(200, asked.value)
  }
  // the media service knows no file for a run that has sent none yet, and says so in its own word: a workflow switched
  // off answers 404 too, and that says nothing of the file
  if (asked.error.kind === 'rejected' && asked.error.status === 404 && asked.error.detail.includes('not-found')) {
    const none: Omit<SourceReceived, 'total'> & { readonly total: null } = { received: 0, total: null, complete: false }
    return answer(200, none)
  }
  return answer(engineRefusal(asked.error))
}

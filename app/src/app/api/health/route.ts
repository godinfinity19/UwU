import { NextResponse } from 'next/server'
import { databaseAnswers } from '@/lib/database/answers'
import { buildSha, isSupabaseConfigured } from '@/lib/env'
import { edgeAnswers } from '@/lib/health/edge-answers'
import { sealedOpens } from '@/lib/health/sealed-opens'
import { readCappedBytes } from '@/lib/net/capped-body'
import { PROOF_BODY_BYTES, isProofBody } from '@/lib/origin/proof-body'
import { asksOurServersHealth } from '@/lib/origin/routes'
import { servedBy } from '@/lib/served-by'

/**
 * Public health endpoint — the deploy workflow's smoke test reads it.
 * `commit` is stamped at build time (deploy.yml passes GITHUB_SHA), so the
 * answer says WHICH build is live, not only that something is. `databaseAnswers` and
 * `servedBy`, which of the API's two homes answered, are read by the tool that
 * switches the home (`scripts/switch-setting.mjs`). `edgeAnswers` is our server's
 * alone to say: the Worker does not knock on its own door. So is `sealedOpens`, and
 * only to the signed question (`?home=ovh`), so an ordinary asker costs no query.
 */
export const dynamic = 'force-dynamic'

/** What our own server says beside the rest; the Worker says neither. */
async function ofOurServer(request: Request): Promise<object> {
  const isProof = asksOurServersHealth(request.method, new URL(request.url))
  const [edge, sealed] = await Promise.all([edgeAnswers(), isProof ? sealedOpens() : null])
  return { edgeAnswers: edge, ...(sealed === null ? {} : { sealedOpens: sealed }) }
}

export async function GET(request: Request) {
  const home = servedBy()
  const [answers, ours] = await Promise.all([
    databaseAnswers(),
    home === 'ovh' ? ofOurServer(request) : {},
  ])
  return NextResponse.json({
    status: 'ok',
    service: 'uwumat9-app',
    commit: buildSha(),
    servedBy: home,
    databaseConfigured: isSupabaseConfigured(),
    databaseAnswers: answers,
    ...ours,
  })
}

/**
 * The signed question with a body, which our server answers with whether that body came to it whole: a page's
 * upload takes the same way. It is asked on a door anyone may knock at, so it reads no more than the body it
 * knows and asks nobody else. Any other POST is refused, as everything but GET was before there was this one.
 */
export async function POST(request: Request): Promise<Response> {
  const isProof = asksOurServersHealth(request.method, new URL(request.url))
  if (servedBy() !== 'ovh' || !isProof) return new Response(null, { status: 405 })
  const bytes = await readCappedBytes(request, PROOF_BODY_BYTES)
  return NextResponse.json({ bodyArrives: bytes !== null && isProofBody(bytes) })
}

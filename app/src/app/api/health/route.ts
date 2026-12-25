import { NextResponse } from 'next/server'
import { askDatabases } from '@/lib/database/answers'
import { buildSha, databasePhase, isSupabaseConfigured } from '@/lib/env'
import { edgeAnswers } from '@/lib/health/edge-answers'
import { sealedOpens } from '@/lib/health/sealed-opens'
import { asksOurServersHealth } from '@/lib/origin/routes'
import { servedBy } from '@/lib/served-by'

/**
 * Public health endpoint — the deploy workflow's smoke test reads it.
 * `commit` is stamped at build time (deploy.yml passes GITHUB_SHA), so the
 * answer says WHICH build is live, not only that something is. The three database
 * fields and `servedBy`, which of the API's two homes answered, are read by the tool
 * that switches them (`scripts/switch-setting.mjs`). `edgeAnswers` is our server's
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
  const [databases, ours] = await Promise.all([
    askDatabases(),
    home === 'ovh' ? ofOurServer(request) : {},
  ])
  return NextResponse.json({
    status: 'ok',
    service: 'uwumat9-app',
    commit: buildSha(),
    servedBy: home,
    supabaseConfigured: isSupabaseConfigured(),
    databasePhase: databasePhase(),
    ...databases,
    ...ours,
  })
}

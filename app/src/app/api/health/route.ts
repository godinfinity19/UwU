import { NextResponse } from 'next/server'
import { askDatabases } from '@/lib/database/answers'
import { buildSha, databasePhase, isSupabaseConfigured } from '@/lib/env'
import { servedBy } from '@/lib/served-by'

/**
 * Public health endpoint — the deploy workflow's smoke test reads it.
 * `commit` is stamped at build time (deploy.yml passes GITHUB_SHA), so the
 * answer says WHICH build is live, not only that something is. The three database
 * fields and `servedBy`, which of the API's two homes answered, are read by the tool
 * that switches them (`scripts/switch-setting.mjs`).
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'uwumat9-app',
    commit: buildSha(),
    servedBy: servedBy(),
    supabaseConfigured: isSupabaseConfigured(),
    databasePhase: databasePhase(),
    ...(await askDatabases()),
  })
}

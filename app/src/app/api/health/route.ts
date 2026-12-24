import { NextResponse } from 'next/server'
import { databaseAnswers } from '@/lib/database/answers'
import { buildSha, databasePhase, isSupabaseConfigured } from '@/lib/env'

/**
 * Public health endpoint — the deploy workflow's smoke test reads it.
 * `commit` is stamped at build time (deploy.yml passes GITHUB_SHA), so the
 * answer says WHICH build is live, not only that something is. The two database
 * fields are read by the tool that switches the database (`lib/database/`).
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'uwumat9-app',
    commit: buildSha(),
    supabaseConfigured: isSupabaseConfigured(),
    databasePhase: databasePhase(),
    databaseAnswers: await databaseAnswers(),
  })
}

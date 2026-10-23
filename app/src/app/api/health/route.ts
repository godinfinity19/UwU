import { NextResponse } from 'next/server'
import { buildSha, isSupabaseConfigured } from '@/lib/env'

/**
 * Public health endpoint — the deploy workflow's smoke test reads it.
 * `commit` is stamped at build time (deploy.yml passes GITHUB_SHA), so the
 * answer says WHICH build is live, not only that something is.
 */
export function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'uwumat9-app',
    commit: buildSha(),
    supabaseConfigured: isSupabaseConfigured(),
  })
}

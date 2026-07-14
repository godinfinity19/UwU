import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getPipelineStatus } from '@/lib/pipeline-status/service'
import { UserFacingError } from '@/lib/errors'

// Live status — never cached, always the current server state (Node runtime: the
// service uses node:crypto + undici transitively via the vault/resilient fetch).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Read-only pipeline status for the header Progress button. Resolves the caller's
 * org from their session, then aggregates n8n + DB state. Polling this endpoint
 * only issues GETs to n8n — it never triggers or mutates a running job.
 */
export async function GET(): Promise<NextResponse> {
  const supabase = createSupabaseServerClient()

  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch (e) {
    // Only a genuinely unauthenticated caller is a 401 — a transient DB/profile
    // read failure must not masquerade as "sign in again" (§6).
    if (e instanceof Error && e.message === 'unauthenticated') {
      return NextResponse.json({ error: 'سجّل الدخول من جديد.' }, { status: 401 })
    }
    console.error('[pipeline/status] org resolve failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'تعذّر جلب حالة الإنتاج.' }, { status: 500 })
  }

  try {
    const snapshot = await getPipelineStatus(orgId)
    return NextResponse.json(snapshot, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    console.error('[pipeline/status]', e instanceof Error ? e.message : e)
    const message = e instanceof UserFacingError ? e.message : 'تعذّر جلب حالة الإنتاج.'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

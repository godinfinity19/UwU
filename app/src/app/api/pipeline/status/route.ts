import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getPipelineStatus } from '@/lib/pipeline-status/service'
import { reconcilePublishJobs } from '@/lib/publishing/reconcile'
import { UserFacingError } from '@/lib/errors'

// Live status — never cached, always the current server state (Node runtime: the
// service uses node:crypto + undici transitively via the vault/resilient fetch).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Pipeline status for the header Progress button. Resolves the caller's org from
 * their session, then aggregates n8n + DB state. Polling this endpoint only issues
 * GETs to n8n — it never triggers or mutates a running job.
 *
 * WHY a read endpoint performs a write: n8n cannot call us back when a publish
 * fails, so a clip left on 'scheduled' by a dead run would sit there forever (the
 * stuck "Uploading..." bug). Something must settle those clips, and this endpoint is
 * already polled by every open dashboard — the cheapest, most reliable heartbeat
 * we have. The reconcile is throttled, idempotent and only moves clips BACKWARD.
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
      return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    }
    console.error('[pipeline/status] org resolve failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Failed to fetch pipeline status.' }, { status: 500 })
  }

  try {
    const snapshot = await getPipelineStatus(orgId)
    // Guarded: self-healing is a bonus, never a precondition for reporting status.
    // A reconcile failure must not turn a healthy snapshot into a 500.
    try {
      await reconcilePublishJobs(orgId, snapshot)
    } catch (e) {
      console.error('[pipeline/status] reconcile failed:', e instanceof Error ? e.message : e)
    }
    return NextResponse.json(snapshot, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    console.error('[pipeline/status]', e instanceof Error ? e.message : e)
    const message = e instanceof UserFacingError ? e.message : 'Failed to fetch pipeline status.'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

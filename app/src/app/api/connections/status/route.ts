import { NextResponse } from 'next/server'
import { getOrgId } from '@/lib/data/org'
import { UserFacingError } from '@/lib/errors'
import { getPlatformStatuses } from '@/lib/platforms'
import { createSupabaseServerClient } from '@/lib/supabase/server'

// Live vault-derived state — never cached (Node runtime: vault → node:crypto).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const GENERIC_ERROR = 'Failed to fetch platform connection status.'

/**
 * Connection status for every platform card. Reads vault key *names* only —
 * secret values never leave the server, let alone this endpoint.
 */
export async function GET(): Promise<NextResponse> {
  const supabase = createSupabaseServerClient()

  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch (e) {
    // Only a genuinely unauthenticated caller is a 401 — transient DB failures
    // must not masquerade as "sign in again" (§6).
    if (e instanceof Error && e.message === 'unauthenticated') {
      return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    }
    console.error('[connections/status] org resolve failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 500 })
  }

  try {
    const statuses = await getPlatformStatuses(orgId)
    return NextResponse.json({ statuses }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    console.error('[connections/status]', e instanceof Error ? e.message : e)
    const message = e instanceof UserFacingError ? e.message : GENERIC_ERROR
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

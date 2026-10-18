import { NextResponse } from 'next/server'

import { getOrgId } from '@/lib/data/org'
import { UserFacingError } from '@/lib/errors'
import { getTikTokCreatorInfo } from '@/lib/publishing/tiktok-creator'
import { createSupabaseServerClient } from '@/lib/supabase/server'

/**
 * The publish sheet asks this the moment TikTok is switched on.
 *
 * It exists as a route rather than a server-component read because the sheet is
 * a client dialog that can open over any page, and the answer must be FRESH each
 * time — a creator may have changed their comment or duet settings in the TikTok
 * app since the page was rendered.
 *
 * The access token never leaves the server: this returns only what the screen is
 * required to display.
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(): Promise<NextResponse> {
  const supabase = createSupabaseServerClient()

  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch (e) {
    if (e instanceof Error && e.message === 'unauthenticated') {
      return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    }
    console.error('[tiktok/creator-info] org resolve failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Failed to resolve your workspace account.' }, { status: 500 })
  }

  try {
    const info = await getTikTokCreatorInfo(orgId)
    return NextResponse.json(info, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    // UserFacingError = the creator can act on it (expired token, daily limit).
    if (e instanceof UserFacingError) {
      return NextResponse.json({ error: e.message }, { status: 400 })
    }
    console.error('[tiktok/creator-info]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Failed to load TikTok creator settings.' }, { status: 500 })
  }
}

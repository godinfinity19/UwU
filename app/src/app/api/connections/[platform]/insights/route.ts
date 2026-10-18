import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getOrgId } from '@/lib/data/org'
import { UserFacingError } from '@/lib/errors'
import { PLATFORM_ORDER, getPlatformInsights, type PlatformId } from '@/lib/platforms'
import { createSupabaseServerClient } from '@/lib/supabase/server'

// External APIs + vault reads — always live, Node runtime (node:crypto, undici).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const GENERIC_ERROR = 'Failed to fetch platform insights.'

// The route param is untrusted input — validate against the registry order (§5).
const paramsSchema = z.object({
  platform: z.enum(PLATFORM_ORDER as [PlatformId, ...PlatformId[]]),
})

type RouteContext = { params: { platform: string } }

/** Normalized insights for one platform (channel totals, recent posts, best times). */
export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  const parsedParams = paramsSchema.safeParse(context.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Unknown platform.' }, { status: 400 })
  }

  const supabase = createSupabaseServerClient()
  let orgId: string
  try {
    orgId = await getOrgId(supabase)
  } catch (e) {
    if (e instanceof Error && e.message === 'unauthenticated') {
      return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    }
    console.error('[connections/insights] org resolve failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 500 })
  }

  try {
    const insights = await getPlatformInsights(orgId, parsedParams.data.platform)
    return NextResponse.json(insights, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    // UserFacingError = the user can act on it (missing keys, expired token) → 400.
    if (e instanceof UserFacingError) {
      return NextResponse.json({ error: e.message }, { status: 400 })
    }
    console.error(
      `[connections/insights] ${parsedParams.data.platform}:`,
      e instanceof Error ? e.message : e,
    )
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 500 })
  }
}

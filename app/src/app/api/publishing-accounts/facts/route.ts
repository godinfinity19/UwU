import { readWindowFacts } from '@/app/(dashboard)/workflows/publish-actions'

/**
 * What a publish window reads of its accounts as it opens (`?account=…`, once for each), as JSON that no cache keeps:
 * what `readWindowFacts` answers. It waits on the accounts' platforms, so it is asked beside the page's server actions
 * and never in their line (ADR-155, ADR-169).
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  const accounts = new URL(request.url).searchParams.getAll('account')
  return Response.json(await readWindowFacts(accounts), { headers: { 'Cache-Control': 'private, no-store' } })
}

import { getOrgId } from '@/lib/data/org'
import { getPlatformStatuses } from '@/lib/platforms'
import type { PlatformStatus } from '@/lib/platforms/types'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { ConnectionsView } from './connections-view'

export const dynamic = 'force-dynamic'

/**
 * Connections stays a Server Component for two reads the studio snapshot cannot
 * carry, and neither may move to the browser:
 *
 *  · the raw `n8n_connections` row — the form has to know a key is stored
 *    (`api_key_ciphertext`) without ever seeing it, so the ciphertext is read
 *    here and only its *presence* crosses to the client;
 *  · `getPlatformStatuses(orgId)` — which vault keys exist per platform. It is
 *    the authority the connect surface acts on, and it lists key *names* only
 *    (never values) behind the service-role client.
 *
 * `view.data.n8n` and `view.connections` in the snapshot answer different
 * questions (the local rows), so both sources are kept and each is used for what
 * it is authoritative about — see the notes in `connections-view.tsx`.
 */
/** `?oauth_ok=` / `?oauth_error=&reason=` — what the round-trip just reported. */
type Search = { oauth_ok?: string; oauth_error?: string; reason?: string }

export default async function ConnectionsPage({ searchParams }: { searchParams: Search }) {
  const supabase = createSupabaseServerClient()
  const { data: n8n } = await supabase.from('n8n_connections').select('*').maybeSingle()

  // First paint gets server-side statuses; the grid keeps them live afterwards.
  let statuses: PlatformStatus[] = []
  try {
    const orgId = await getOrgId(supabase)
    statuses = await getPlatformStatuses(orgId)
  } catch {
    /* unauthenticated edge — layout redirects; render empty statuses */
  }

  return (
    <ConnectionsView
      n8n={n8n}
      statuses={statuses}
      outcome={{
        ok: searchParams.oauth_ok ?? null,
        error: searchParams.oauth_error ?? null,
        reason: searchParams.reason ?? null,
      }}
    />
  )
}

import { getOrgId } from '@/lib/data/org'
import { getSourceVideos } from '@/lib/data/sources'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { StudioSources } from './studio-sources'

export const dynamic = 'force-dynamic'

/**
 * The studio — the source library, and the only door work enters through.
 *
 * This half stays on the server for exactly ONE reason: **source covers are
 * presigned per request**. The `StudioData` snapshot the (dashboard) layout loads
 * already carries every other fact a source has — status, duration, the claim,
 * the worker's error, the frame size — so the client half reads all of that from
 * `useStudio()` rather than fetching it twice. What the snapshot cannot carry is a
 * URL to a private object: the clip posters live in a private bucket and are
 * reachable only through a signed link that dies in an hour. Baking those into a
 * cached snapshot would serve dead links, so they are minted here, on every
 * request, and handed down as props.
 *
 * `getSourceVideos` also computes each source's cover from its first clip's
 * thumbnail — source videos have no poster of their own.
 */
export default async function StudioPage(): Promise<React.ReactElement> {
  const supabase = createSupabaseServerClient()
  /* No auth guard here: the (dashboard) layout is the gate and already resolved
     the org for this request. A second "sign in to continue" screen below a shell
     that only renders for a signed-in user was unreachable code. */
  const orgId = await getOrgId(supabase)
  const sources = await getSourceVideos(orgId)

  const covers: Record<string, string> = {}
  for (const source of sources) {
    if (source.cover_url !== null) covers[source.id] = source.cover_url
  }

  return <StudioSources covers={covers} />
}

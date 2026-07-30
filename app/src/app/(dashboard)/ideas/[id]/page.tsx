import type { ReactElement } from 'react'
import { z } from 'zod'

import { createSupabaseServerClient } from '@/lib/supabase/server'
import { IdeaDetail, type PlatformNote } from './detail'

// This route reads a live row per request, so it can never be cached.
export const dynamic = 'force-dynamic'

/**
 * The server half of one idea: the three prose fields the studio snapshot cannot
 * carry.
 *
 * Everything else on this page — title, tag, summary, benefit, timing, cost, the
 * platform list itself — comes from the snapshot the dashboard layout already
 * loaded, and is NOT re-queried here. What is missing from it is real: `details`
 * stores `length`, `quota` and `best_time` as Arabic prose, while the studio
 * contract models duration and hour as numbers, so the mapper substitutes its own
 * defaults (60s, 20:00) for every row. Those defaults are not data, and the words
 * are — so the words are read here and handed to the client half.
 *
 * The read is RLS-scoped (anon key + the caller's session), exactly as before.
 */
// `.catch` per field, not per object: a row that stored a number where prose was
// expected loses that one field, not its two healthy neighbours.
const prose = z.string().trim().min(1).optional().catch(undefined)

const detailsSchema = z.object({ length: prose, quota: prose, best_time: prose })

export default async function IdeaDetailPage({
  params,
}: {
  params: { id: string }
}): Promise<ReactElement> {
  const supabase = createSupabaseServerClient()

  const { data } = await supabase
    .from('idea_platforms')
    .select('platform, details')
    .eq('idea_id', params.id)

  // Parsed, not cast: `details` is untyped jsonb at the database boundary, and a
  // row carrying a number where prose is expected must be dropped, not rendered.
  const notes: Record<string, PlatformNote> = {}
  for (const row of data ?? []) {
    const parsed = detailsSchema.safeParse(row.details ?? {})
    if (!parsed.success) continue
    notes[row.platform] = {
      length: parsed.data.length ?? null,
      quota: parsed.data.quota ?? null,
      bestTime: parsed.data.best_time ?? null,
    }
  }

  // The 404 belongs to the client half: the snapshot is the source of truth for
  // which ideas exist, and an idea with no platform rows is not shown at all.
  return <IdeaDetail notes={notes} />
}

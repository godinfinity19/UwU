import { getDashboardClips } from '@/lib/data/clips'
import { getOrgId } from '@/lib/data/org'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/shell/PageHeader'
import { Empty } from '@/components/ui/States'
import { PipelineBoard } from './pipeline-board'
import type { ClipMedia } from './clip-preview'

export const dynamic = 'force-dynamic'

/**
 * The pipeline's server half — and it exists for exactly one reason.
 *
 * Every row on this page comes from the single `loadStudioData()` snapshot the
 * dashboard layout already took, so the page does NOT re-query clips for its
 * content. What it must still do per request is mint the signed media links:
 * clip video and thumbnail objects are private, `getDashboardClips` presigns them
 * for one hour through the active object store, and a one-hour link cannot live in
 * a snapshot that is derived and re-derived on the client. Drop this and every
 * preview on the review bench goes blank — which is the same as asking the owner
 * to approve clips they cannot watch.
 */
export default async function PipelinePage() {
  const supabase = createSupabaseServerClient()

  let orgId: string | null = null
  try {
    orgId = await getOrgId(supabase)
  } catch {
    orgId = null
  }

  if (!orgId) {
    return (
      <>
        <PageHeader title="Pipeline" lede="Active work only — drafts, approved, and scheduled clips." />
        <Empty
          icon="lock"
          headline="Sign in to continue"
          body="We need your account to load your drafts."
          action={{ label: 'Sign in', href: '/login' }}
        />
      </>
    )
  }

  const clips = await getDashboardClips(orgId)
  const media: Record<string, ClipMedia> = {}
  for (const clip of clips) {
    media[clip.id] = { previewUrl: clip.preview_url, thumbUrl: clip.thumb_url }
  }

  return <PipelineBoard media={media} />
}

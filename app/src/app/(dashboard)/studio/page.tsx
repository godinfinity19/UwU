import { Clapperboard, Film } from 'lucide-react'
import { PageHeader, EmptyState, Badge } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getN8nConnection } from '@/lib/data/connections'
import { getSourceVideos } from '@/lib/data/sources'
import { PipelineControls } from '../pipeline/pipeline-controls'
import { SourceGrid } from './source-grid'

export const dynamic = 'force-dynamic'

/**
 * The Studio: the single entry point. Paste a long-video link (or process the
 * channel's latest), then every original video shows up as a card — click one to
 * see the clips extracted from it, laid out as a workflow (`/studio/[id]`).
 */
export default async function StudioPage() {
  const supabase = createSupabaseServerClient()

  let orgId: string | null = null
  try {
    orgId = await getOrgId(supabase)
  } catch {
    orgId = null
  }

  if (!orgId) {
    return (
      <div>
        <PageHeader title="الاستوديو" description="الصق رابط فيديو طويل ← مقاطع رأسية جاهزة للنشر." />
        <EmptyState
          icon={<Clapperboard className="h-10 w-10" />}
          title="سجّل الدخول للاستمرار"
          description="محتاجين نعرف حسابك لعرض مصادرك."
        />
      </div>
    )
  }

  const [conn, sources] = await Promise.all([getN8nConnection(orgId), getSourceVideos(orgId)])
  const connected = Boolean(conn?.base_url)

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />

      <div className="relative space-y-6">
        <PageHeader
          title="الاستوديو"
          description="الصق رابط فيديو طويل، والنظام يقصّه مقاطع — كل فيديو أصلي وكليباته في مكان واحد."
          action={<Badge tone={sources.length ? 'brand' : 'muted'}>{sources.length} فيديو</Badge>}
        />

        <FadeIn>
          <PipelineControls connected={connected} />
        </FadeIn>

        {sources.length === 0 ? (
          <EmptyState
            icon={<Film className="h-10 w-10" />}
            title="لسه مفيش فيديوهات"
            description="الصق رابط يوتيوب فوق أو اضغط «معالجة آخر فيديو» — الفيديو الأصلي هيظهر هنا وكليباته جواه."
          />
        ) : (
          <SourceGrid sources={sources} />
        )}
      </div>
    </div>
  )
}

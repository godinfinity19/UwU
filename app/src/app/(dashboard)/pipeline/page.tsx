import { Clapperboard } from 'lucide-react'
import { PageHeader, EmptyState, Badge } from '@/components/ui'
import { FadeIn, Stagger, StaggerItem } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getN8nConnection } from '@/lib/data/connections'
import { getDashboardClips } from '@/lib/data/clips'
import { PipelineControls } from './pipeline-controls'
import { ClipCard } from './clip-card'

export const dynamic = 'force-dynamic'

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
      <div>
        <PageHeader title="خط الإنتاج والمسودات" description="من فيديو طويل ← مقاطع رأسية جاهزة." />
        <EmptyState
          icon={<Clapperboard className="h-10 w-10" />}
          title="سجّل الدخول للاستمرار"
          description="محتاجين نعرف حسابك لعرض مسوداتك."
        />
      </div>
    )
  }

  const [conn, clips] = await Promise.all([getN8nConnection(orgId), getDashboardClips(orgId)])
  const connected = Boolean(conn?.base_url)

  const counts = {
    draft: clips.filter((c) => c.status === 'draft').length,
    approved: clips.filter((c) => c.status === 'approved').length,
  }

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />

      <div className="relative space-y-6">
        <PageHeader
          title="خط الإنتاج والمسودات"
          description="شغّل النظام، راجع المقاطع، واعتمد أو ارفض قبل النشر."
          action={
            <div className="flex gap-2">
              <Badge tone="brand">{counts.draft} مسودة</Badge>
              <Badge tone="success">{counts.approved} معتمد</Badge>
            </div>
          }
        />

        <FadeIn>
          <PipelineControls connected={connected} />
        </FadeIn>

        {clips.length === 0 ? (
          <EmptyState
            icon={<Clapperboard className="h-10 w-10" />}
            title="لسه مفيش مقاطع"
            description="اضغط «معالجة آخر فيديو» أو الصق رابط يوتيوب فوق — المسودات هتظهر هنا كبطاقات بمعاينة وكابشن ودرجة انتشار."
          />
        ) : (
          <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {clips.map((clip) => (
              <StaggerItem key={clip.id}>
                <ClipCard clip={clip} />
              </StaggerItem>
            ))}
          </Stagger>
        )}
      </div>
    </div>
  )
}

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, Clapperboard } from 'lucide-react'
import { PageHeader, EmptyState } from '@/components/ui'
import { GlowBackdrop } from '@/components/decor'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getSourceWithClips } from '@/lib/data/sources'
import { SourceWorkflow } from './source-workflow'

export const dynamic = 'force-dynamic'

type RouteParams = { params: { id: string } }

/** One source and the clips extracted from it, as a workflow graph. */
export default async function SourceDetailPage({ params }: RouteParams) {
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
        <PageHeader title="الفيديو الأصلي" description="المقاطع المستخرجة منه." />
        <EmptyState
          icon={<Clapperboard className="h-10 w-10" />}
          title="سجّل الدخول للاستمرار"
          description="محتاجين نعرف حسابك لعرض المصدر."
        />
      </div>
    )
  }

  const data = await getSourceWithClips(orgId, params.id)
  if (!data) notFound()

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />

      <div className="relative space-y-5">
        <Link
          href="/studio"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-fg"
        >
          <ArrowRight className="h-4 w-4" /> رجوع للاستوديو
        </Link>

        <PageHeader
          title={data.source.title || 'فيديو بدون عنوان'}
          description="المقاطع دي كلها اتقصّت من الفيديو الأصلي ده — راجع وانشر كل واحد."
        />

        {data.clips.length === 0 ? (
          <EmptyState
            icon={<Clapperboard className="h-10 w-10" />}
            title="لسه مفيش مقاطع"
            description="الفيديو ده لسه بيتعالج، أو لسه ماطلعش منه مقاطع — جرّب تاني بعد شوية."
          />
        ) : (
          <SourceWorkflow source={data.source} clips={data.clips} />
        )}
      </div>
    </div>
  )
}

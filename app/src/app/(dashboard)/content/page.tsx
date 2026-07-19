import { LibraryBig } from 'lucide-react'
import { PageHeader, EmptyState, Badge } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getDashboardClips } from '@/lib/data/clips'
import { ContentLibrary } from './content-library'

export const dynamic = 'force-dynamic'

/**
 * The content library — every clip ever produced with status filters, the way
 * YouTube Studio's Content tab works. The pipeline page stays the workbench
 * (work in progress only); finished work lives and is found here.
 */
export default async function ContentPage() {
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
        <PageHeader title="المحتوى" description="كل المقاطع اللي اتعملت — بفلترة حسب الحالة." />
        <EmptyState
          icon={<LibraryBig className="h-10 w-10" />}
          title="سجّل الدخول للاستمرار"
          description="محتاجين نعرف حسابك لعرض محتواك."
        />
      </div>
    )
  }

  const clips = await getDashboardClips(orgId)
  const published = clips.filter((c) => c.status === 'published').length

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />

      <div className="relative space-y-6">
        <PageHeader
          title="المحتوى"
          description="مكتبة كل المقاطع — منشور، جارٍ الرفع، معتمد، مسودة، مرفوض."
          action={
            <div className="flex gap-2">
              <Badge tone="success">{published} منشور</Badge>
              <Badge tone="brand">{clips.length} إجمالي</Badge>
            </div>
          }
        />

        <FadeIn>
          <ContentLibrary clips={clips} />
        </FadeIn>
      </div>
    </div>
  )
}

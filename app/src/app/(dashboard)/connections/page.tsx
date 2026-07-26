import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getPlatformStatuses } from '@/lib/platforms'
import { PLATFORM_ORDER } from '@/lib/platforms/registry'
import type { PlatformStatus } from '@/lib/platforms/types'
import { Badge, PageHeader, SectionTitle } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import { PlatformGrid } from '@/components/platforms/platform-grid'
import { N8nConnectForm } from './n8n-connect-form'

export const dynamic = 'force-dynamic'

export default async function ConnectionsPage() {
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

  const connectedCount = statuses.filter((s) => s.state === 'connected').length

  return (
    <div>
      <FadeIn>
        <PageHeader
          title="الاتصال والحسابات"
          description="اربط سيرفر n8n وحسابات المنصات — كل المفاتيح بتتخزن مشفّرة في الخزنة."
        />
      </FadeIn>

      <div className="space-y-10">
        <FadeIn delay={0.05}>
          <N8nConnectForm connection={n8n} />
        </FadeIn>

        <FadeIn delay={0.1}>
          <div className="space-y-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SectionTitle>حسابات المنصات</SectionTitle>
                <Badge tone={connectedCount > 0 ? 'success' : 'muted'}>
                  <span className="ltr">{connectedCount}/{PLATFORM_ORDER.length}</span>
                  <span className="ms-1">متصلة</span>
                </Badge>
              </div>
              <p className="-mt-2 max-w-3xl text-base text-muted">
                كل منصة ليها حاوية بحالتها اللحظية — اضغط على أي منصة للربط اليدوي بالمفاتيح (حسب وثائق
                المنصة الرسمية) ولعرض التحليلات وأفضل أوقات النشر.
              </p>
            </div>
            <PlatformGrid initialStatuses={statuses} />
          </div>
        </FadeIn>
      </div>
    </div>
  )
}

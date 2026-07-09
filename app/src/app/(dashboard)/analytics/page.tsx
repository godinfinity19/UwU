import { BarChart3 } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/ui'

export const dynamic = 'force-dynamic'

export default function AnalyticsPage() {
  return (
    <div>
      <PageHeader title="التحليلات والتقارير" description="المشاهدات والتفاعل لكل مقطع/منصة/فترة." />
      <EmptyState
        icon={<BarChart3 className="h-10 w-10" />}
        title="التحليلات تبدأ في المرحلة 3"
        description="بعد بدء النشر، هتظهر هنا المشاهدات والتفاعل والاحتفاظ وأفضل المقاطع، مع زر توليد تقرير."
      />
    </div>
  )
}

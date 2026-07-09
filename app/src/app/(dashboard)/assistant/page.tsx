import { Sparkles } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/ui'

export const dynamic = 'force-dynamic'

export default function AssistantPage() {
  return (
    <div>
      <PageHeader title="المساعد الذكي" description="اطلب من المساعد ينفّذ المهام — مع حواجز أمان." />
      <EmptyState
        icon={<Sparkles className="h-10 w-10" />}
        title="المساعد الذكي يبدأ في المرحلة 4"
        description="هتقدر تقوله «قصّ فيديو إمبارح وجدول أحسن 3 مقاطع لبكرة»، وينفّذها عبر الأدوات — والخطوات الخطيرة (نشر/صرف) تفضل معلّقة لموافقتك."
      />
    </div>
  )
}

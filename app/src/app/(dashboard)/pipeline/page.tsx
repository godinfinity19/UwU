import { Clapperboard } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/ui'

export const dynamic = 'force-dynamic'

export default function PipelinePage() {
  return (
    <div>
      <PageHeader
        title="خط الإنتاج والمسودات"
        description="من فيديو طويل ← مقاطع رأسية جاهزة للنشر."
      />
      <EmptyState
        icon={<Clapperboard className="h-10 w-10" />}
        title="خط الإنتاج يبدأ في المرحلة 2"
        description="هنا هتلصق رابط يوتيوب، والنظام (عبر n8n) ينزّل الفيديو، يختار أفضل اللحظات، ويقصّها 9:16. المسودات هتظهر كبطاقات بمعاينة ودرجة انتشار وأزرار (اعتماد / تعديل / جدولة / نشر)."
      />
    </div>
  )
}

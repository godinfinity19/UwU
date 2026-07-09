import { Calendar } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/ui'

export const dynamic = 'force-dynamic'

export default function CalendarPage() {
  return (
    <div>
      <PageHeader title="التقويم والجدولة" description="جدول المنشورات المجدولة لكل منصة." />
      <EmptyState
        icon={<Calendar className="h-10 w-10" />}
        title="الجدولة تبدأ في المرحلة 3"
        description="تقويم شهري/أسبوعي بالمنشورات المجدولة، مع السحب لإعادة الجدولة وإنشاء/تعديل منشور — بعد ربط حسابات المنصات."
      />
    </div>
  )
}

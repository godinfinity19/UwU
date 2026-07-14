import type { ReactNode } from 'react'
import { CalendarClock, CalendarDays, MousePointerClick, Send } from 'lucide-react'
import { Badge, Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { FadeIn, Stagger, StaggerItem } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'

export const dynamic = 'force-dynamic'

const PLANNED = [
  {
    icon: <CalendarDays className="h-5 w-5" />,
    title: 'عرض شهري وأسبوعي',
    description: 'تقويم كامل بكل المنشورات المجدولة لكل منصة في مكان واحد.',
  },
  {
    icon: <MousePointerClick className="h-5 w-5" />,
    title: 'سحب لإعادة الجدولة',
    description: 'حرّك أي منشور بين المواعيد بالسحب — مع اقتراح أفضل وقت نشر.',
  },
  {
    icon: <Send className="h-5 w-5" />,
    title: 'طابور لكل منصة',
    description: 'إنشاء وتعديل المنشورات وربطها بحساباتك بعد اكتمال ربط المنصات.',
  },
] as const

export default function CalendarPage() {
  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />
      <div className="relative">
        <FadeIn>
          <PageHeader
            title="التقويم والجدولة"
            description="جدول المنشورات المجدولة لكل منصة."
            action={<Badge tone="brand">المرحلة 3</Badge>}
          />
        </FadeIn>

        <FadeIn delay={0.08}>
          <EmptyState
            icon={<CalendarClock className="h-6 w-6" />}
            title="الجدولة تبدأ في المرحلة 3"
            description="تقويم شهري/أسبوعي بالمنشورات المجدولة، مع السحب لإعادة الجدولة وإنشاء/تعديل منشور — بعد ربط حسابات المنصات."
          />
        </FadeIn>

        <div className="mt-6">
          <SectionTitle>ما الذي سيأتي</SectionTitle>
          <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {PLANNED.map((feature) => (
              <StaggerItem key={feature.title} className="h-full">
                <PreviewCard {...feature} />
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </div>
    </div>
  )
}

function PreviewCard({
  icon,
  title,
  description,
}: {
  icon: ReactNode
  title: string
  description: string
}) {
  return (
    <Card className="h-full">
      <CardBody className="space-y-3">
        <span className="gradient-brand flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-glow">
          {icon}
        </span>
        <h3 className="text-sm font-semibold text-fg">{title}</h3>
        <p className="text-sm leading-relaxed text-muted">{description}</p>
      </CardBody>
    </Card>
  )
}

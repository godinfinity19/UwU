import type { ReactNode } from 'react'
import { MessageSquare, ShieldCheck, Sparkles, Wand2 } from 'lucide-react'
import { Badge, Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { FadeIn, Stagger, StaggerItem } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'

export const dynamic = 'force-dynamic'

const PLANNED = [
  {
    icon: <MessageSquare className="h-5 w-5" />,
    title: 'أوامر بلغتك الطبيعية',
    description: 'اطلب مثل «قصّ فيديو إمبارح وجدول أحسن 3 مقاطع لبكرة» بالعربي.',
  },
  {
    icon: <Wand2 className="h-5 w-5" />,
    title: 'تنفيذ عبر الأدوات',
    description: 'المساعد يشغّل خط الإنتاج، الجدولة، والتحليلات نيابةً عنك.',
  },
  {
    icon: <ShieldCheck className="h-5 w-5" />,
    title: 'حواجز أمان',
    description: 'الخطوات الخطيرة (نشر أو صرف) تفضل معلّقة لموافقتك قبل التنفيذ.',
  },
] as const

export default function AssistantPage() {
  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />
      <div className="relative">
        <FadeIn>
          <PageHeader
            title="المساعد الذكي"
            description="اطلب من المساعد ينفّذ المهام — مع حواجز أمان."
            action={<Badge tone="brand">المرحلة 4</Badge>}
          />
        </FadeIn>

        <FadeIn delay={0.08}>
          <EmptyState
            icon={<Sparkles className="h-6 w-6" />}
            title="المساعد الذكي يبدأ في المرحلة 4"
            description="هتقدر تقوله «قصّ فيديو إمبارح وجدول أحسن 3 مقاطع لبكرة»، وينفّذها عبر الأدوات — والخطوات الخطيرة (نشر/صرف) تفضل معلّقة لموافقتك."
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

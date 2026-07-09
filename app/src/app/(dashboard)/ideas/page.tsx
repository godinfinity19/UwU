import Link from 'next/link'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, EmptyState, PageHeader } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn, MotionCard, Stagger, StaggerItem } from '@/components/motion/primitives'
import { IDEA_STATUS_LABELS, IDEA_STATUS_TONE } from '@/lib/constants'

export const dynamic = 'force-dynamic'

export default async function IdeasPage() {
  const supabase = createSupabaseServerClient()
  const { data: ideas } = await supabase
    .from('ideas')
    .select('*')
    .order('created_at', { ascending: true })

  return (
    <div>
      <FadeIn>
        <PageHeader title="أفكار المحتوى" description="أفكار جاهزة للتنفيذ — اضغط على أي فكرة للتفاصيل." />
      </FadeIn>

      {!ideas || ideas.length === 0 ? (
        <EmptyState title="لا توجد أفكار بعد" description="طبّق ملف الـ seed أو أضف فكرة جديدة." />
      ) : (
        <Stagger className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {ideas.map((idea) => (
            <StaggerItem key={idea.id}>
              <Link href={`/ideas/${idea.id}`} className="block h-full">
                <MotionCard className="h-full p-5">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-2xl">{idea.emoji ?? '💡'}</span>
                      <h3 className="text-base font-semibold">{idea.title}</h3>
                    </div>
                    <Badge tone={IDEA_STATUS_TONE[idea.status]}>
                      {IDEA_STATUS_LABELS[idea.status]}
                    </Badge>
                  </div>
                  {idea.summary && <p className="text-sm text-muted">{idea.summary}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    {idea.tag && <Badge tone="brand">{idea.tag}</Badge>}
                    {idea.timing && <span className="text-muted">⏱ {idea.timing}</span>}
                    {(idea.cost_low !== null || idea.cost_high !== null) && (
                      <span className="text-muted">
                        💰 <Money amountUsd={idea.cost_low ?? idea.cost_high ?? 0} /> شهريًا
                      </span>
                    )}
                  </div>
                </MotionCard>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </div>
  )
}

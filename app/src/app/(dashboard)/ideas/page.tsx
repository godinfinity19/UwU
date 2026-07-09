import Link from 'next/link'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, EmptyState, PageHeader } from '@/components/ui'
import { Money } from '@/components/currency-provider'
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
      <PageHeader title="أفكار المحتوى" description="أفكار جاهزة للتنفيذ — اضغط على أي فكرة للتفاصيل." />

      {!ideas || ideas.length === 0 ? (
        <EmptyState title="لا توجد أفكار بعد" description="طبّق ملف الـ seed أو أضف فكرة جديدة." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {ideas.map((idea) => (
            <Link key={idea.id} href={`/ideas/${idea.id}`}>
              <Card className="h-full transition hover:-translate-y-0.5 hover:shadow-pop">
                <CardBody>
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
                </CardBody>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

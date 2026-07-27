import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn } from '@/components/motion/primitives'
import { IDEA_STATUS_LABELS, IDEA_STATUS_TONE, PLATFORM_LABELS } from '@/lib/constants'
import type { Platform } from '@/types/db'

export const dynamic = 'force-dynamic'

export default async function IdeaDetailPage({ params }: { params: { id: string } }) {
  const supabase = createSupabaseServerClient()

  const [{ data: idea }, { data: platforms }] = await Promise.all([
    supabase.from('ideas').select('*').eq('id', params.id).maybeSingle(),
    supabase.from('idea_platforms').select('*').eq('idea_id', params.id),
  ])

  if (!idea) notFound()

  return (
    <div className="relative">

      <div className="relative">
        <Link
          href="/ideas"
          className="mb-6 inline-flex min-h-[44px] items-center gap-2 text-base text-brand transition-colors hover:text-brand-dark hover:underline"
        >
          <ArrowRight className="h-4 w-4" /> رجوع للأفكار
        </Link>

        <FadeIn>
          <PageHeader
            title={`${idea.emoji ?? '💡'} ${idea.title}`}
            description={idea.summary ?? undefined}
            action={<Badge tone={IDEA_STATUS_TONE[idea.status]}>{IDEA_STATUS_LABELS[idea.status]}</Badge>}
          />
        </FadeIn>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {idea.benefit && (
              <Card>
                <CardBody>
                  <SectionTitle>الفائدة</SectionTitle>
                  <p className="text-base leading-relaxed text-fg">{idea.benefit}</p>
                </CardBody>
              </Card>
            )}

            <Card>
              <CardBody>
                <SectionTitle>التوزيع على المنصات</SectionTitle>
                {platforms && platforms.length > 0 ? (
                  <div className="space-y-4">
                    {platforms.map((p) => (
                      // Nested inside a card, so this is the flat #1a1f37 tile —
                      // one gradient surface per stack, never two.
                      <div
                        key={p.id}
                        className="rounded-xl bg-card2/70 p-4 ring-1 ring-inset ring-border/40"
                      >
                        <div className="mb-2 text-base font-medium text-fg">
                          {PLATFORM_LABELS[p.platform as Platform] ?? p.platform}
                        </div>
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm text-muted sm:grid-cols-4">
                          {p.details.format && (
                            <div>
                              <dt>الصيغة</dt>
                              <dd className="mt-0.5 text-fg">{p.details.format}</dd>
                            </div>
                          )}
                          {p.details.length && (
                            <div>
                              <dt>المدة</dt>
                              <dd className="mt-0.5 text-fg">{p.details.length}</dd>
                            </div>
                          )}
                          {p.details.quota && (
                            <div>
                              <dt>الكمية</dt>
                              <dd className="mt-0.5 text-fg">{p.details.quota}</dd>
                            </div>
                          )}
                          {p.details.best_time && (
                            <div>
                              <dt>أفضل وقت</dt>
                              <dd className="mt-0.5 text-fg">{p.details.best_time}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-base text-muted">لا توجد تفاصيل منصات لهذه الفكرة.</p>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <CardBody>
                <SectionTitle>معلومات سريعة</SectionTitle>
                <dl className="space-y-4 text-base">
                  {idea.tag && (
                    <div className="flex items-center justify-between">
                      <dt className="text-muted">التصنيف</dt>
                      <dd>
                        <Badge tone="brand">{idea.tag}</Badge>
                      </dd>
                    </div>
                  )}
                  {idea.timing && (
                    <div className="flex items-center justify-between">
                      <dt className="text-muted">التوقيت</dt>
                      <dd className="text-fg">{idea.timing}</dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">التكلفة الشهرية</dt>
                    <dd className="font-medium text-fg">
                      <CostRange low={idea.cost_low} high={idea.cost_high} />
                    </dd>
                  </div>
                </dl>
              </CardBody>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}

// Currency-aware range needs the client currency context via <Money>.
function CostRange({ low, high }: { low: number | null; high: number | null }) {
  if (low === null && high === null) return <>—</>
  if (low !== null && high !== null && low !== high) {
    return (
      <span className="ltr tnum inline-block">
        <Money amountUsd={low} /> – <Money amountUsd={high} />
      </span>
    )
  }
  return <Money amountUsd={(low ?? high) as number} />
}

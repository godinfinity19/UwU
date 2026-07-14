import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'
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
      <GlowBackdrop tone="brand" />

      <div className="relative">
        <Link
          href="/ideas"
          className="mb-4 inline-flex items-center gap-1 text-sm text-brand transition-colors hover:text-brand/80"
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

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {idea.benefit && (
              <Card>
                <CardBody>
                  <SectionTitle>الفائدة</SectionTitle>
                  <p className="text-sm leading-relaxed text-fg">{idea.benefit}</p>
                </CardBody>
              </Card>
            )}

            <Card>
              <CardBody>
                <SectionTitle>التوزيع على المنصات</SectionTitle>
                {platforms && platforms.length > 0 ? (
                  <div className="space-y-3">
                    {platforms.map((p) => (
                      <div
                        key={p.id}
                        className="relative overflow-hidden rounded-xl border border-border bg-white/[0.02] p-3"
                      >
                        <span aria-hidden className="gradient-brand absolute inset-y-0 start-0 w-1" />
                        <div className="mb-1 ps-2 font-semibold text-brand">
                          {PLATFORM_LABELS[p.platform as Platform] ?? p.platform}
                        </div>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 ps-2 text-sm text-muted sm:grid-cols-4">
                          {p.details.format && (
                            <div>
                              <dt className="text-xs">الصيغة</dt>
                              <dd className="text-fg">{p.details.format}</dd>
                            </div>
                          )}
                          {p.details.length && (
                            <div>
                              <dt className="text-xs">المدة</dt>
                              <dd className="text-fg">{p.details.length}</dd>
                            </div>
                          )}
                          {p.details.quota && (
                            <div>
                              <dt className="text-xs">الكمية</dt>
                              <dd className="text-fg">{p.details.quota}</dd>
                            </div>
                          )}
                          {p.details.best_time && (
                            <div>
                              <dt className="text-xs">أفضل وقت</dt>
                              <dd className="text-fg">{p.details.best_time}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">لا توجد تفاصيل منصات لهذه الفكرة.</p>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardBody>
                <SectionTitle>معلومات سريعة</SectionTitle>
                <dl className="space-y-3 text-sm">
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
                    <dd className="font-semibold text-fg">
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
      <span className="ltr inline-block text-gradient-brand">
        <Money amountUsd={low} /> – <Money amountUsd={high} />
      </span>
    )
  }
  return <Money amountUsd={(low ?? high) as number} />
}

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'

export const dynamic = 'force-dynamic'

export default async function ToolDetailPage({ params }: { params: { id: string } }) {
  const supabase = createSupabaseServerClient()
  const { data: tool } = await supabase.from('tools').select('*').eq('id', params.id).maybeSingle()

  if (!tool) notFound()

  const isFree = tool.price_low === 0 && tool.price_high === 0

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />

      <div className="relative">
        <Link
          href="/tools"
          className="mb-4 inline-flex items-center gap-1 text-sm text-brand transition-colors hover:text-brand/80"
        >
          <ArrowRight className="h-4 w-4" /> رجوع للأدوات
        </Link>

        <FadeIn>
          <PageHeader
            title={tool.name}
            description={tool.category ?? undefined}
            action={
              isFree ? (
                <Badge tone="success">مجاني</Badge>
              ) : (
                <span className="text-lg font-bold">
                  <span className="ltr inline-block text-gradient-brand">
                    <Money amountUsd={tool.price_low ?? 0} />
                    {tool.price_high && tool.price_high !== tool.price_low ? (
                      <>
                        {' – '}
                        <Money amountUsd={tool.price_high} />
                      </>
                    ) : null}
                  </span>
                  {tool.unit && <span className="ms-1 text-sm font-normal text-muted">/ {tool.unit}</span>}
                </span>
              )
            }
          />
        </FadeIn>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {tool.purpose && (
              <Card>
                <CardBody>
                  <SectionTitle>الغرض</SectionTitle>
                  <p className="text-sm leading-relaxed text-fg">{tool.purpose}</p>
                </CardBody>
              </Card>
            )}
            {tool.when_needed && (
              <Card>
                <CardBody>
                  <SectionTitle>إمتى تحتاجها</SectionTitle>
                  <p className="text-sm leading-relaxed text-fg">{tool.when_needed}</p>
                </CardBody>
              </Card>
            )}
            {tool.note && (
              <Card>
                <CardBody>
                  <SectionTitle>ملاحظة</SectionTitle>
                  <p className="text-sm leading-relaxed text-fg">{tool.note}</p>
                </CardBody>
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card>
              <CardBody>
                <SectionTitle>بدائل</SectionTitle>
                {tool.alts.length > 0 ? (
                  <ul className="space-y-1.5 text-sm text-fg">
                    {tool.alts.map((alt) => (
                      <li
                        key={alt}
                        className="rounded-lg bg-white/5 px-3 py-1.5 ring-1 ring-inset ring-white/10"
                      >
                        {alt}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">لا توجد بدائل مسجّلة.</p>
                )}
              </CardBody>
            </Card>

            {tool.url && (
              <a
                href={tool.url}
                target="_blank"
                rel="noopener noreferrer"
                className="gradient-brand flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition-transform hover:-translate-y-0.5"
              >
                <ExternalLink className="h-4 w-4" /> زيارة الموقع
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

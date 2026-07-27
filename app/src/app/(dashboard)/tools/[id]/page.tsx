import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn } from '@/components/motion/primitives'

export const dynamic = 'force-dynamic'

export default async function ToolDetailPage({ params }: { params: { id: string } }) {
  const supabase = createSupabaseServerClient()
  const { data: tool } = await supabase.from('tools').select('*').eq('id', params.id).maybeSingle()

  if (!tool) notFound()

  const isFree = tool.price_low === 0 && tool.price_high === 0

  return (
    <div className="relative">

      <div className="relative">
        <Link
          href="/tools"
          className="mb-6 inline-flex min-h-[44px] items-center gap-2 text-base text-brand transition-colors hover:text-brand-dark hover:underline"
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
                <span className="font-display text-lg font-medium text-fg">
                  <span className="ltr tnum inline-block">
                    <Money amountUsd={tool.price_low ?? 0} />
                    {tool.price_high && tool.price_high !== tool.price_low ? (
                      <>
                        {' – '}
                        <Money amountUsd={tool.price_high} />
                      </>
                    ) : null}
                  </span>
                  {tool.unit && <span className="ms-2 text-sm font-normal text-muted">/ {tool.unit}</span>}
                </span>
              )
            }
          />
        </FadeIn>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {tool.purpose && (
              <Card>
                <CardBody>
                  <SectionTitle>الغرض</SectionTitle>
                  <p className="text-base leading-relaxed text-fg">{tool.purpose}</p>
                </CardBody>
              </Card>
            )}
            {tool.when_needed && (
              <Card>
                <CardBody>
                  <SectionTitle>إمتى تحتاجها</SectionTitle>
                  <p className="text-base leading-relaxed text-fg">{tool.when_needed}</p>
                </CardBody>
              </Card>
            )}
            {tool.note && (
              <Card>
                <CardBody>
                  <SectionTitle>ملاحظة</SectionTitle>
                  <p className="text-base leading-relaxed text-fg">{tool.note}</p>
                </CardBody>
              </Card>
            )}
          </div>

          <div className="space-y-6">
            <Card>
              <CardBody>
                <SectionTitle>بدائل</SectionTitle>
                {tool.alts.length > 0 ? (
                  // Rows nested in a card use the flat #1a1f37 tile, not a
                  // second gradient surface.
                  <ul className="space-y-2 text-base text-fg">
                    {tool.alts.map((alt) => (
                      <li
                        key={alt}
                        className="rounded-xl bg-card2/70 px-4 py-2.5 ring-1 ring-inset ring-border/40"
                      >
                        {alt}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-base text-muted">لا توجد بدائل مسجّلة.</p>
                )}
              </CardBody>
            </Card>

            {/* Primary action: the violet gradient button — brightens and picks
                up the accent glow on hover, press-scales via .btn-pop. */}
            {tool.url && (
              <a
                href={tool.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-pop flex items-center justify-center gap-2 px-6 py-3 text-base"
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

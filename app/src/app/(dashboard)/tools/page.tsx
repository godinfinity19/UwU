import type { ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, Coins, Gift, Layers, Wrench } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn, MotionCard, Stagger, StaggerItem } from '@/components/motion/primitives'

export const dynamic = 'force-dynamic'

export default async function ToolsPage() {
  const supabase = createSupabaseServerClient()

  const [{ data: toolsData }, { data: scenarios }] = await Promise.all([
    supabase.from('tools').select('*').order('category', { ascending: true }),
    supabase.from('cost_scenarios').select('*').order('low', { ascending: true }),
  ])

  const tools = toolsData ?? []
  const grouped = groupByCategory(tools)

  // --- Real aggregates for the stat strip ---
  const freeCount = tools.filter((t) => t.price_low === 0 && t.price_high === 0).length
  const categoryCount = Object.keys(grouped).length
  const lows = tools.map((t) => t.price_low).filter((v): v is number => v != null)
  const highs = tools.map((t) => t.price_high).filter((v): v is number => v != null)
  const minPrice = lows.length ? Math.min(...lows) : null
  const maxPrice = highs.length ? Math.max(...highs) : null

  return (
    <div className="relative">

      <div className="relative">
        <FadeIn>
          <PageHeader
            title="الأدوات والتكاليف"
            description="كل الأدوات اللازمة للمصنع + سيناريوهات الميزانية."
          />
        </FadeIn>

        {tools.length > 0 && (
          <Stagger className="mb-12 grid grid-cols-2 gap-6 lg:grid-cols-4">
            <StaggerItem>
              <StatTile label="إجمالي الأدوات" value={tools.length} icon={<Wrench className="h-5 w-5" />} />
            </StaggerItem>
            <StaggerItem>
              <StatTile label="أدوات مجانية" value={freeCount} icon={<Gift className="h-5 w-5" />} tone="success" />
            </StaggerItem>
            <StaggerItem>
              <StatTile label="عدد الفئات" value={categoryCount} icon={<Layers className="h-5 w-5" />} />
            </StaggerItem>
            {minPrice !== null && maxPrice !== null && (
              <StaggerItem>
                <StatTile
                  label="نطاق الأسعار"
                  tone="warning"
                  icon={<Coins className="h-5 w-5" />}
                  value={
                    <span className="ltr inline-block">
                      <Money amountUsd={minPrice} /> – <Money amountUsd={maxPrice} />
                    </span>
                  }
                />
              </StaggerItem>
            )}
          </Stagger>
        )}

        {scenarios && scenarios.length > 0 && (
          <div className="mb-12">
            <SectionTitle>سيناريوهات التكلفة</SectionTitle>
            <Stagger className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {scenarios.map((s) => (
                <StaggerItem key={s.id}>
                  <Card className="h-full">
                    <CardBody className="flex h-full flex-col">
                      <h3 className="text-base font-medium text-fg">{s.name}</h3>
                      {s.description && (
                        <p className="mt-2 text-sm leading-relaxed text-muted">{s.description}</p>
                      )}
                      <p className="font-display mt-auto pt-6 text-xl font-medium text-fg">
                        <span className="ltr tnum inline-block">
                          <Money amountUsd={s.low} /> – <Money amountUsd={s.high} />
                        </span>
                      </p>
                      <p className="mt-1 text-sm text-muted">شهريًا</p>
                    </CardBody>
                  </Card>
                </StaggerItem>
              ))}
            </Stagger>
          </div>
        )}

        <SectionTitle>الأدوات</SectionTitle>
        {tools.length === 0 ? (
          <EmptyState title="لا توجد أدوات بعد" description="طبّق ملف الـ seed لعرض قائمة الأدوات." />
        ) : (
          <div className="space-y-10">
            {Object.entries(grouped).map(([category, items]) => (
              <div key={category}>
                <div className="mb-4 flex items-center gap-3">
                  <h3 className="text-sm font-medium text-muted-strong">{category}</h3>
                  <span className="rounded-pill bg-card2 px-3 py-0.5 text-sm tnum text-muted ring-1 ring-inset ring-border/50">
                    {items.length}
                  </span>
                </div>
                <Stagger className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                  {items.map((tool) => (
                    <StaggerItem key={tool.id}>
                      <Link href={`/tools/${tool.id}`} className="group block h-full">
                        {/* Interactive surface: Vision UI answers a pointer with
                            a small lift, a blue edge and the accent glow. */}
                        <MotionCard className="hover-lift flex h-full flex-col p-6 hover:border-brand/50 hover:shadow-glow">
                          <div className="flex items-start justify-between gap-3">
                            <h4 className="text-base font-medium text-fg">{tool.name}</h4>
                            <span className="shrink-0 whitespace-nowrap text-sm font-medium">
                              {tool.price_low === 0 && tool.price_high === 0 ? (
                                <Badge tone="success">مجاني</Badge>
                              ) : (
                                <span className="ltr tnum inline-block text-fg">
                                  <Money amountUsd={tool.price_low ?? 0} />
                                  {tool.price_high && tool.price_high !== tool.price_low ? (
                                    <>
                                      {' – '}
                                      <Money amountUsd={tool.price_high} />
                                    </>
                                  ) : null}
                                </span>
                              )}
                            </span>
                          </div>
                          {tool.purpose && (
                            <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted">{tool.purpose}</p>
                          )}
                          <span className="mt-auto inline-flex items-center gap-1.5 pt-6 text-sm font-medium text-brand transition-colors group-hover:text-brand-dark">
                            التفاصيل
                            <ArrowLeft className="h-4 w-4" />
                          </span>
                        </MotionCard>
                      </Link>
                    </StaggerItem>
                  ))}
                </Stagger>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function groupByCategory<T extends { category: string | null }>(items: T[]): Record<string, T[]> {
  return items.reduce<Record<string, T[]>>((acc, item) => {
    const key = item.category ?? 'أخرى'
    ;(acc[key] ??= []).push(item)
    return acc
  }, {})
}

type StatTone = 'brand' | 'success' | 'warning'

// Vision UI's mini-stat anatomy: the icon lives in a small gradient well, and
// the neutral default is the info blue→cyan gradient with a white glyph. The
// semantic tones keep their meaning through a soft tint of the same hue, since
// the system only ships gradient utilities for the two accents.
const STAT_TILE_TONES: Record<StatTone, string> = {
  brand: 'bg-gradient-info text-white',
  success: 'bg-success-fill/15 text-success ring-1 ring-inset ring-success-fill/25',
  warning: 'bg-warning-fill/15 text-warning ring-1 ring-inset ring-warning-fill/25',
}

/** Compact non-link stat tile for the list-page header (icon + label + value). */
function StatTile({
  icon,
  label,
  value,
  tone = 'brand',
}: {
  icon: ReactNode
  label: string
  value: ReactNode
  tone?: StatTone
}) {
  return (
    <Card className="h-full">
      <CardBody className="flex items-center gap-4 p-6">
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-button ${STAT_TILE_TONES[tone]}`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm text-muted">{label}</p>
          <p className="font-display mt-1 text-xl font-medium tnum text-fg">{value}</p>
        </div>
      </CardBody>
    </Card>
  )
}

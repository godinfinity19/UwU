import type { ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, Coins, Gift, Layers, Wrench } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn, MotionCard, Stagger, StaggerItem } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'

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
      <GlowBackdrop tone="brand" />

      <div className="relative">
        <FadeIn>
          <PageHeader
            title="الأدوات والتكاليف"
            description="كل الأدوات اللازمة للمصنع + سيناريوهات الميزانية."
          />
        </FadeIn>

        {tools.length > 0 && (
          <Stagger className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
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
          <div className="mb-8">
            <SectionTitle>سيناريوهات التكلفة</SectionTitle>
            <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {scenarios.map((s) => (
                <StaggerItem key={s.id}>
                  <Card className="h-full">
                    <CardBody className="flex h-full flex-col">
                      <h3 className="font-semibold text-fg">{s.name}</h3>
                      {s.description && (
                        <p className="mt-1 text-xs leading-relaxed text-muted">{s.description}</p>
                      )}
                      <p className="mt-auto pt-3 text-xl font-bold">
                        <span className="ltr inline-block text-gradient-brand">
                          <Money amountUsd={s.low} /> – <Money amountUsd={s.high} />
                        </span>
                      </p>
                      <p className="text-xs text-muted">شهريًا</p>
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
          <div className="space-y-6">
            {Object.entries(grouped).map(([category, items]) => (
              <div key={category}>
                <div className="mb-2 flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-muted">{category}</h3>
                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs text-muted ring-1 ring-inset ring-white/10">
                    {items.length}
                  </span>
                </div>
                <Stagger className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {items.map((tool) => (
                    <StaggerItem key={tool.id}>
                      <Link href={`/tools/${tool.id}`} className="group block h-full">
                        <MotionCard className="flex h-full flex-col p-4">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-semibold text-fg">{tool.name}</h4>
                            <span className="shrink-0 whitespace-nowrap text-sm font-semibold">
                              {tool.price_low === 0 && tool.price_high === 0 ? (
                                <Badge tone="success">مجاني</Badge>
                              ) : (
                                <span className="ltr inline-block text-brand">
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
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{tool.purpose}</p>
                          )}
                          <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-muted transition-colors group-hover:text-brand">
                            التفاصيل
                            <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-1" />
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

const STAT_TILE_TONES: Record<StatTone, string> = {
  brand: 'bg-brand-soft text-brand ring-brand/20',
  success: 'bg-success/10 text-success ring-success/20',
  warning: 'bg-warning/10 text-warning ring-warning/20',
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
      <CardBody className="flex items-center gap-3 p-4">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${STAT_TILE_TONES[tone]}`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted">{label}</p>
          <p className="mt-0.5 text-xl font-bold tnum text-fg">{value}</p>
        </div>
      </CardBody>
    </Card>
  )
}

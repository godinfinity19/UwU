import type { ReactNode } from 'react'
import Link from 'next/link'
import { Activity, ArrowLeft, Coins, Lightbulb, Sparkles } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, EmptyState, PageHeader } from '@/components/ui'
import { Money } from '@/components/currency-provider'
import { FadeIn, MotionCard, Stagger, StaggerItem } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'
import { IDEA_STATUS_LABELS, IDEA_STATUS_TONE } from '@/lib/constants'
import type { Idea } from '@/types/db'

export const dynamic = 'force-dynamic'

export default async function IdeasPage() {
  const supabase = createSupabaseServerClient()
  const { data } = await supabase
    .from('ideas')
    .select('*')
    .order('created_at', { ascending: true })

  const ideas = (data ?? []) as Idea[]

  // --- Real aggregates for the stat strip (never fabricated) ---
  const activeCount = ideas.filter((i) => i.status === 'active').length
  const newCount = ideas.filter((i) => i.status === 'new').length
  const lows = ideas.map((i) => i.cost_low).filter((v): v is number => v != null)
  const highs = ideas.map((i) => i.cost_high).filter((v): v is number => v != null)
  const minCost = lows.length ? Math.min(...lows) : null
  const maxCost = highs.length ? Math.max(...highs) : null

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />

      <div className="relative">
        <FadeIn>
          <PageHeader title="أفكار المحتوى" description="أفكار جاهزة للتنفيذ — اضغط على أي فكرة للتفاصيل." />
        </FadeIn>

        {ideas.length > 0 && (
          <Stagger className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StaggerItem>
              <StatTile label="إجمالي الأفكار" value={ideas.length} icon={<Lightbulb className="h-5 w-5" />} />
            </StaggerItem>
            <StaggerItem>
              <StatTile label="أفكار نشطة" value={activeCount} icon={<Activity className="h-5 w-5" />} tone="success" />
            </StaggerItem>
            <StaggerItem>
              <StatTile label="أفكار جديدة" value={newCount} icon={<Sparkles className="h-5 w-5" />} />
            </StaggerItem>
            {minCost !== null && maxCost !== null && (
              <StaggerItem>
                <StatTile
                  label="نطاق التكلفة الشهرية"
                  tone="warning"
                  icon={<Coins className="h-5 w-5" />}
                  value={
                    <span className="ltr inline-block">
                      <Money amountUsd={minCost} /> – <Money amountUsd={maxCost} />
                    </span>
                  }
                />
              </StaggerItem>
            )}
          </Stagger>
        )}

        {ideas.length === 0 ? (
          <EmptyState title="لا توجد أفكار بعد" description="طبّق ملف الـ seed أو أضف فكرة جديدة." />
        ) : (
          <Stagger className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {ideas.map((idea) => (
              <StaggerItem key={idea.id}>
                <Link href={`/ideas/${idea.id}`} className="group block h-full">
                  <MotionCard className="flex h-full flex-col p-5">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 text-xl ring-1 ring-inset ring-white/10">
                          {idea.emoji ?? '💡'}
                        </span>
                        <h3 className="text-base font-semibold text-fg">{idea.title}</h3>
                      </div>
                      <Badge tone={IDEA_STATUS_TONE[idea.status]}>{IDEA_STATUS_LABELS[idea.status]}</Badge>
                    </div>
                    {idea.summary && <p className="text-sm leading-relaxed text-muted">{idea.summary}</p>}
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                      {idea.tag && <Badge tone="brand">{idea.tag}</Badge>}
                      {idea.timing && <span className="text-muted">⏱ {idea.timing}</span>}
                      {(idea.cost_low !== null || idea.cost_high !== null) && (
                        <span className="text-muted">
                          💰 <Money amountUsd={idea.cost_low ?? idea.cost_high ?? 0} /> شهريًا
                        </span>
                      )}
                      <ArrowLeft className="ms-auto h-4 w-4 shrink-0 text-muted transition-all duration-200 group-hover:-translate-x-1 group-hover:text-brand" />
                    </div>
                  </MotionCard>
                </Link>
              </StaggerItem>
            ))}
          </Stagger>
        )}
      </div>
    </div>
  )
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

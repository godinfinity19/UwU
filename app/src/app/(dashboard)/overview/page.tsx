import Link from 'next/link'
import { ArrowLeft, Clapperboard, Eye, Film, Gauge, PlayCircle } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getAudienceGeo, type GeoDatum } from '@/lib/data/audience-geo'
import { KpiCard } from '@/components/kpi-card'
import { AiInsightCard } from '@/components/ai-insight-card'
import { AudienceMapCard } from '@/components/audience-map'
import { Card, CardBody, EmptyState, SectionTitle } from '@/components/ui'
import {
  AreaTrend,
  CostBarChart,
  DonutChart,
  RadialGauge,
  type DonutSlice,
} from '@/components/charts/lazy'
import { CHART, CLIP_STATUS_COLOR, CLIP_STATUS_LABEL } from '@/components/charts/theme'
import { FadeIn, RevealOnScroll, RevealStagger, Stagger, StaggerItem } from '@/components/motion/primitives'

export const dynamic = 'force-dynamic'

const START_STEPS = [
  { href: '/profile', label: 'املأ ملف المحتوى (النيتش، الهدف، الميزانية)' },
  { href: '/connections', label: 'اربط منصاتك (يوتيوب، فيسبوك، إنستجرام)' },
  { href: '/pipeline', label: 'شغّل خط الإنتاج على أول فيديو' },
  { href: '/settings', label: 'اضبط مستوى الأتمتة والنشر' },
] as const

const DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Count clips per Cairo-day for the last `days` days → area-trend series. */
function buildDailyCounts(createdAts: string[], days = 14) {
  const buckets = new Map<string, number>()
  const today = new Date()
  const order: string[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86_400_000)
    const key = DAY_FMT.format(d)
    buckets.set(key, 0)
    order.push(key)
  }
  for (const iso of createdAts) {
    const key = DAY_FMT.format(new Date(iso))
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1)
  }
  return order.map((key) => ({ label: key.slice(5).replace('-', '/'), value: buckets.get(key) ?? 0 }))
}

type ClipRow = { status: string | null; virality_score: number | null; created_at: string }

export default async function OverviewPage() {
  const supabase = createSupabaseServerClient()

  let orgId: string | null = null
  try {
    orgId = await getOrgId(supabase)
  } catch {
    orgId = null
  }

  const [clipsRes, budgetRes, scenariosRes, audienceGeo] = await Promise.all([
    supabase.from('clips').select('status, virality_score, created_at'),
    supabase.from('content_profile').select('budget_monthly').maybeSingle(),
    supabase.from('cost_scenarios').select('name, low, high').order('low', { ascending: true }),
    orgId ? getAudienceGeo(supabase, orgId) : Promise.resolve<GeoDatum[]>([]),
  ])

  const clips = (clipsRes.data ?? []) as ClipRow[]
  const scenarios = scenariosRes.data ?? []

  // --- Aggregates (all real, from the clips table) ---
  const total = clips.length
  const statusCounts = clips.reduce<Record<string, number>>((acc, c) => {
    const s = c.status ?? 'draft'
    acc[s] = (acc[s] ?? 0) + 1
    return acc
  }, {})
  const published = statusCounts.published ?? 0
  const draftsPending = statusCounts.draft ?? 0

  const scores = clips.map((c) => c.virality_score).filter((v): v is number => v != null)
  const rawAvg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0
  const avgVirality = Math.round(rawAvg <= 1 ? rawAvg * 100 : rawAvg)

  const daily = buildDailyCounts(clips.map((c) => c.created_at))
  const now = Date.now()
  const thisWeek = clips.filter((c) => now - new Date(c.created_at).getTime() < 7 * 86_400_000).length
  const lastWeek = clips.filter((c) => {
    const age = now - new Date(c.created_at).getTime()
    return age >= 7 * 86_400_000 && age < 14 * 86_400_000
  }).length
  const wow = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : thisWeek > 0 ? 100 : 0

  const donut: DonutSlice[] = Object.entries(statusCounts)
    .map(([status, value]) => ({
      label: CLIP_STATUS_LABEL[status] ?? status,
      value,
      color: CLIP_STATUS_COLOR[status] ?? CHART.slate,
    }))
    .sort((a, b) => b.value - a.value)

  const sparkFromDaily = daily.map((d) => d.value)
  const maxDay = Math.max(0, ...sparkFromDaily)

  const insights = [
    total > 0
      ? `تم إنتاج ${total} مقطع حتى الآن — منها ${published} منشور و${draftsPending} بانتظار مراجعتك.`
      : 'ابدأ بمعالجة أول فيديو من خط الإنتاج لتظهر رؤاك ومقاطعك هنا.',
    total > 0
      ? `متوسط قابلية الانتشار ${avgVirality}% — ${avgVirality >= 70 ? 'أداء ممتاز، استمر على نفس النمط.' : 'في تحسّن، جرّب لحظات أقوى في البداية.'}`
      : 'الذكاء الاصطناعي هيختار أقوى اللحظات ويقيّم قابلية انتشار كل مقطع تلقائيًا.',
    thisWeek > 0
      ? `أنتجت ${thisWeek} مقطع هذا الأسبوع${lastWeek > 0 ? ` مقابل ${lastWeek} الأسبوع الماضي.` : '.'}`
      : `أعلى يوم إنتاج سجّل ${maxDay} مقاطع خلال آخر أسبوعين.`,
  ]

  const heroStats = [
    { label: 'إجمالي المقاطع', value: String(total) },
    { label: 'منشورة', value: String(published) },
    { label: 'متوسط الانتشار', value: `${avgVirality}%` },
  ]

  return (
    <div className="space-y-8">
      {/* The dashboard's front door. This replaced a WebGL hero: the old
          `HeroSection` rendered an interactive three.js orb, which cost
          three + @react-three/fiber (~600 kB of dependency) to decorate a page
          whose job is to report numbers. The numbers are now the hero, in the
          incoming system's own card language, and the 3D dependency is gone. */}
      <FadeIn>
        <Card>
          <CardBody className="flex flex-wrap items-end justify-between gap-8">
            <div className="min-w-0 max-w-xl">
              <h1 className="font-display text-hero font-semibold leading-tight text-fg">
                مصنع الريلز بتاعك، شغّال على مدار الساعة
              </h1>
              <p className="mt-3 text-lead leading-relaxed text-muted">
                من الفيديو الطويل لريلز منشور — أتمتة كاملة بالذكاء الاصطناعي عبر كل منصاتك.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link href="/pipeline" className="btn-pop">
                  افتح خط الإنتاج
                </Link>
                <Link href="/connections" className="btn-ghost">
                  اربط منصاتك
                </Link>
              </div>
            </div>

            <dl className="flex flex-wrap gap-x-10 gap-y-4">
              {heroStats.map((stat) => (
                <div key={stat.label}>
                  <dt className="text-xs text-muted">{stat.label}</dt>
                  <dd className="mt-1 font-display text-stat font-bold tnum text-fg">{stat.value}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      </FadeIn>

      {/* KPI row */}
      <Stagger className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4" delay={0.05}>
        <StaggerItem>
          <KpiCard
            label="إجمالي المقاطع"
            count={total}
            href="/pipeline"
            icon={<Film className="h-5 w-5" />}
            tone="brand"
            spark={sparkFromDaily}
            sparkTone="brand"
            delta={{
              value: `${Math.abs(wow)}%`,
              direction: wow >= 0 ? 'up' : 'down',
              label: 'مقارنة بالأسبوع الماضي',
            }}
          />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="مقاطع منشورة"
            count={published}
            hint="على المنصات المربوطة"
            href="/analytics"
            icon={<Eye className="h-5 w-5" />}
            tone="success"
            spark={sparkFromDaily}
            sparkTone="success"
          />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="بانتظار المراجعة"
            count={draftsPending}
            hint="مسودات جاهزة للاعتماد"
            href="/pipeline"
            icon={<Clapperboard className="h-5 w-5" />}
            tone="warning"
          />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="متوسط قابلية الانتشار"
            value={`${avgVirality}%`}
            hint="تقييم الذكاء الاصطناعي"
            href="/analytics"
            icon={<Gauge className="h-5 w-5" />}
            tone="brand"
            sparkTone="sky"
          />
        </StaggerItem>
      </Stagger>

      {/* Activity trend + status donut */}
      <RevealStagger className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <StaggerItem className="lg:col-span-2">
          <Card className="h-full">
            <CardBody>
              <SectionTitle>نشاط الإنتاج — آخر ١٤ يوم</SectionTitle>
              <AreaTrend data={daily} valueSuffix=" مقطع" />
            </CardBody>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card className="h-full">
            <CardBody>
              <SectionTitle>توزيع حالة المقاطع</SectionTitle>
              <div className="pt-2">
                <DonutChart data={donut} centerValue={total} centerLabel="مقطع" />
              </div>
            </CardBody>
          </Card>
        </StaggerItem>
      </RevealStagger>

      {/* Audience geography + quality gauge */}
      <RevealStagger className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <StaggerItem className="lg:col-span-2">
          <AudienceMapCard data={audienceGeo} />
        </StaggerItem>
        <StaggerItem>
          <Card className="h-full">
            <CardBody className="flex h-full flex-col">
              <SectionTitle>متوسط الجودة</SectionTitle>
              <div className="flex flex-1 items-center justify-center py-2">
                <RadialGauge value={avgVirality} label="قابلية الانتشار" sublabel={`${total} مقطع`} />
              </div>
            </CardBody>
          </Card>
        </StaggerItem>
      </RevealStagger>

      {/* AI insights + getting started */}
      <RevealStagger className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <StaggerItem className="lg:col-span-2">
          <AiInsightCard insights={insights} href="/analytics" />
        </StaggerItem>
        <StaggerItem>
          {/* The one violet-gradient card on the screen. Everything inside it is
              painted in white/alpha rather than the theme tokens, so it stays
              legible over the gradient in both themes. */}
          <Card variant="gradient" className="h-full">
            <CardBody>
              <h2 className="mb-4 flex items-center gap-2.5 font-display text-lg font-medium text-white">
                <span aria-hidden className="h-4 w-1 shrink-0 rounded-pill bg-white/70" />
                ابدأ من هنا
              </h2>
              <ul className="space-y-2">
                {START_STEPS.map((step, i) => (
                  <li key={step.href}>
                    <Link
                      href={step.href}
                      className="hover-lift group flex items-center gap-3 rounded-button border border-transparent p-3 hover:border-white/25 hover:bg-white/10"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/25 bg-white/10 text-sm font-medium tnum text-white">
                        {i + 1}
                      </span>
                      <span className="text-base text-white">{step.label}</span>
                      <ArrowLeft className="ms-auto h-4 w-4 shrink-0 text-white/60 transition-colors group-hover:text-white" />
                    </Link>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </StaggerItem>
      </RevealStagger>

      {/* Cost scenarios */}
      <RevealOnScroll>
        <Card>
          <CardBody>
            <SectionTitle>مقارنة سيناريوهات التكلفة</SectionTitle>
            {scenarios.length > 0 ? (
              <CostBarChart data={scenarios} />
            ) : (
              <EmptyState
                title="لا توجد سيناريوهات بعد"
                description="طبّق ملف الـ seed لعرض التكاليف."
              />
            )}
          </CardBody>
        </Card>
      </RevealOnScroll>
    </div>
  )
}

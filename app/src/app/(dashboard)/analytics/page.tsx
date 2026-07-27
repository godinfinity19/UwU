import Link from 'next/link'
import { BarChart3, Clock, Film, Flame, PlayCircle, Send } from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { getDashboardClips, type DashboardClip } from '@/lib/data/clips'
import { KpiCard } from '@/components/kpi-card'
import { AiInsightCard } from '@/components/ai-insight-card'
import { Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import {
  AreaTrend,
  DonutChart,
  GradientBars,
  RadialGauge,
  type BarPoint,
  type DonutSlice,
} from '@/components/charts/lazy'
import { CHART, CLIP_STATUS_COLOR, CLIP_STATUS_LABEL } from '@/components/charts/theme'
import { FadeIn, RevealOnScroll, Stagger, StaggerItem } from '@/components/motion/primitives'
import { TopClipsTable, type TopClipRow } from './top-clips-table'

export const dynamic = 'force-dynamic'

const TREND_DAYS = 30
const TOP_CLIPS_LIMIT = 8

const DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Clip-status → Badge tone, so the ranking table's status chips stay on-palette. */
const STATUS_TONE: Record<string, TopClipRow['statusTone']> = {
  published: 'success',
  approved: 'brand',
  scheduled: 'warning',
  draft: 'muted',
  rejected: 'muted',
  failed: 'danger',
}

/** Virality-score bands for the distribution chart (upper bound exclusive). */
const VIRALITY_BANDS = [
  { label: '0–20', min: 0, max: 20 },
  { label: '20–40', min: 20, max: 40 },
  { label: '40–60', min: 40, max: 60 },
  { label: '60–80', min: 60, max: 80 },
  { label: '80–100', min: 80, max: 101 },
] as const

/** Scores can arrive as a 0–1 fraction or a 0–100 value — normalize to percent. */
const normalizeVirality = (value: number): number => Math.round(value <= 1 ? value * 100 : value)

/** A clip's effective length in seconds (explicit duration, else the cut range). */
function clipDurationSeconds(clip: DashboardClip): number | null {
  if (clip.duration_s != null) return clip.duration_s
  if (clip.start_s != null && clip.end_s != null) return clip.end_s - clip.start_s
  return null
}

/** Seconds → m:ss (rendered LTR inside the RTL page). */
function formatTimecode(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Count clips per Cairo-day for the last `days` days → area-trend series. */
function buildDailyCounts(createdAts: string[], days = TREND_DAYS) {
  const buckets = new Map<string, number>()
  const order: string[] = []
  const today = new Date()
  for (let i = days - 1; i >= 0; i--) {
    const key = DAY_FMT.format(new Date(today.getTime() - i * 86_400_000))
    buckets.set(key, 0)
    order.push(key)
  }
  for (const iso of createdAts) {
    const key = DAY_FMT.format(new Date(iso))
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1)
  }
  return order.map((key) => ({ label: key.slice(5).replace('-', '/'), value: buckets.get(key) ?? 0 }))
}

export default async function AnalyticsPage() {
  const supabase = createSupabaseServerClient()

  let orgId: string | null = null
  try {
    orgId = await getOrgId(supabase)
  } catch {
    orgId = null
  }

  if (!orgId) {
    return (
      <div>
        <PageHeader title="التحليلات" description="المشاهدات والتفاعل لكل مقطع/منصة/فترة." />
        <EmptyState
          icon={<BarChart3 className="h-10 w-10" />}
          title="سجّل الدخول للاستمرار"
          description="محتاجين نعرف حسابك لعرض تحليلات مقاطعك."
        />
      </div>
    )
  }

  const clips = await getDashboardClips(orgId)

  // --- Aggregates (all real, derived from the clips table) ---
  const total = clips.length
  const statusCounts = clips.reduce<Record<string, number>>((acc, c) => {
    acc[c.status] = (acc[c.status] ?? 0) + 1
    return acc
  }, {})
  const published = statusCounts.published ?? 0
  const publishRate = total > 0 ? Math.round((published / total) * 100) : 0

  const scores = clips
    .map((c) => c.virality_score)
    .filter((v): v is number => v != null)
    .map(normalizeVirality)
  const avgVirality = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0
  const topScore = scores.length ? Math.max(...scores) : 0

  const durations = clips
    .map(clipDurationSeconds)
    .filter((v): v is number => v != null && v > 0)
  const avgDuration = durations.length
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : 0

  const daily = buildDailyCounts(clips.map((c) => c.created_at))
  const sparkFromDaily = daily.map((d) => d.value)
  const maxDay = Math.max(0, ...sparkFromDaily)

  const now = Date.now()
  const thisWeek = clips.filter((c) => now - new Date(c.created_at).getTime() < 7 * 86_400_000).length
  const lastWeek = clips.filter((c) => {
    const age = now - new Date(c.created_at).getTime()
    return age >= 7 * 86_400_000 && age < 14 * 86_400_000
  }).length
  const wow = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : thisWeek > 0 ? 100 : 0

  // Status donut
  const donut: DonutSlice[] = Object.entries(statusCounts)
    .map(([status, value]) => ({
      label: CLIP_STATUS_LABEL[status] ?? status,
      value,
      color: CLIP_STATUS_COLOR[status] ?? CHART.slate,
    }))
    .sort((a, b) => b.value - a.value)

  // Virality distribution across score bands
  const viralityBars: BarPoint[] = VIRALITY_BANDS.map((band) => ({
    label: band.label,
    value: scores.filter((s) => s >= band.min && s < band.max).length,
  }))

  // Top clips by virality
  const topClips: TopClipRow[] = clips
    .filter((c) => c.virality_score != null)
    .sort((a, b) => normalizeVirality(b.virality_score ?? 0) - normalizeVirality(a.virality_score ?? 0))
    .slice(0, TOP_CLIPS_LIMIT)
    .map((c, i) => {
      const seconds = clipDurationSeconds(c)
      return {
        id: c.id,
        rank: i + 1,
        title: c.source_title ?? c.title ?? 'مقطع بدون عنوان',
        href: c.post_url,
        durationLabel: seconds != null ? formatTimecode(seconds) : '—',
        score: normalizeVirality(c.virality_score ?? 0),
        statusLabel: CLIP_STATUS_LABEL[c.status] ?? c.status,
        statusTone: STATUS_TONE[c.status] ?? 'muted',
      }
    })

  const insights = [
    `حلّلنا ${total} مقطع${topScore > 0 ? ` — أعلى قابلية انتشار سجّلها مقطع بـ${topScore}%.` : '.'}`,
    avgVirality >= 70
      ? `متوسط قابلية الانتشار ${avgVirality}% — أداء ممتاز، حافظ على نفس النمط في الهوك.`
      : `متوسط قابلية الانتشار ${avgVirality}% — جرّب لحظات أقوى في أول ٣ ثوانٍ لرفع المعدل.`,
    published > 0
      ? `نُشر ${published} من ${total} مقطع (${publishRate}%) على المنصات المربوطة.`
      : 'لسه مفيش مقاطع منشورة — اعتمد مسوّدة وابدأ النشر ليظهر أداؤها هنا.',
    thisWeek > 0
      ? `أنتجت ${thisWeek} مقطع هذا الأسبوع${lastWeek > 0 ? ` مقابل ${lastWeek} الأسبوع الماضي.` : '.'}`
      : `أعلى يوم إنتاج سجّل ${maxDay} مقاطع خلال آخر ${TREND_DAYS} يوم.`,
  ]

  return (
    <div className="relative">
      <div className="relative">
        <FadeIn>
          {/* Page head mirrors the shared PageHeader: h3 (30px) at weight 500
              with a 14px muted subtitle. */}
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-medium text-fg">التحليلات</h1>
              <p className="mt-2 text-sm text-muted">
                أداء مقاطعك — الإنتاج، قابلية الانتشار، وأفضل اللحظات.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="chip inline-flex items-center gap-2">
                <span
                  aria-hidden
                  className="bg-gradient-info h-1.5 w-1.5 rounded-full shadow-glow"
                />
                آخر {TREND_DAYS} يوم
              </span>
              <Link
                href="/pipeline"
                className="btn-pop inline-flex items-center gap-2 px-5 py-3 text-sm"
              >
                <PlayCircle className="h-4 w-4" />
                خط الإنتاج
              </Link>
            </div>
          </div>
        </FadeIn>

        {total === 0 ? (
          <EmptyState
            icon={<BarChart3 className="h-10 w-10" />}
            title="لسه مفيش بيانات لتحليلها"
            description="شغّل خط الإنتاج على أول فيديو — أول ما تظهر المقاطع، هتلاقي هنا نشاط الإنتاج وقابلية الانتشار وأفضل المقاطع."
          />
        ) : (
          <>
            {/* KPI row */}
            <Stagger className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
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
                  hint={`${publishRate}% من الإجمالي`}
                  href="/pipeline"
                  icon={<Send className="h-5 w-5" />}
                  tone="success"
                  spark={sparkFromDaily}
                  sparkTone="success"
                />
              </StaggerItem>
              <StaggerItem>
                <KpiCard
                  label="متوسط قابلية الانتشار"
                  value={`${avgVirality}%`}
                  hint="تقييم الذكاء الاصطناعي"
                  href="/analytics"
                  icon={<Flame className="h-5 w-5" />}
                  tone="brand"
                  sparkTone="sky"
                />
              </StaggerItem>
              <StaggerItem>
                <KpiCard
                  label="متوسط مدة المقطع"
                  value={<span className="ltr">{formatTimecode(avgDuration)}</span>}
                  hint="دقيقة:ثانية لكل مقطع"
                  href="/pipeline"
                  icon={<Clock className="h-5 w-5" />}
                  tone="warning"
                />
              </StaggerItem>
            </Stagger>

            {/* Production trend + status donut */}
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <RevealOnScroll className="lg:col-span-2">
                <Card className="h-full">
                  <CardBody>
                    <SectionTitle>نشاط الإنتاج — آخر {TREND_DAYS} يوم</SectionTitle>
                    <AreaTrend data={daily} valueSuffix=" مقطع" />
                  </CardBody>
                </Card>
              </RevealOnScroll>

              <RevealOnScroll delay={0.08}>
                <Card className="h-full">
                  <CardBody>
                    <SectionTitle>توزيع حالة المقاطع</SectionTitle>
                    <div className="pt-2">
                      <DonutChart data={donut} centerValue={total} centerLabel="مقطع" />
                    </div>
                  </CardBody>
                </Card>
              </RevealOnScroll>
            </div>

            {/* Virality distribution + average gauge */}
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <RevealOnScroll className="lg:col-span-2">
                <Card className="h-full">
                  <CardBody>
                    <SectionTitle>توزيع قابلية الانتشار حسب النطاق</SectionTitle>
                    {scores.length > 0 ? (
                      <GradientBars data={viralityBars} valueSuffix=" مقطع" />
                    ) : (
                      // Inline, not <EmptyState> — that component IS a card, so
                      // nesting it here stacked two gradient surfaces and two
                      // glowing hairlines inside one another.
                      <div className="py-12 text-center">
                        <p className="font-display text-base font-medium text-fg">
                          لا توجد درجات انتشار بعد
                        </p>
                        <p className="mt-2 text-sm text-muted">
                          هيتحسب تقييم الانتشار تلقائيًا لكل مقطع جديد.
                        </p>
                      </div>
                    )}
                  </CardBody>
                </Card>
              </RevealOnScroll>

              <RevealOnScroll delay={0.08}>
                <Card className="h-full">
                  <CardBody className="flex h-full flex-col">
                    <SectionTitle>متوسط قابلية الانتشار</SectionTitle>
                    <div className="flex flex-1 items-center justify-center py-2">
                      <RadialGauge
                        value={avgVirality}
                        label="قابلية الانتشار"
                        sublabel={`${scores.length} مقطع مُقيَّم`}
                      />
                    </div>
                  </CardBody>
                </Card>
              </RevealOnScroll>
            </div>

            {/* Top clips + AI insights */}
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <RevealOnScroll className="lg:col-span-2">
                <Card className="h-full">
                  <CardBody>
                    <SectionTitle>أفضل المقاطع</SectionTitle>
                    {topClips.length > 0 ? (
                      <TopClipsTable rows={topClips} />
                    ) : (
                      // Inline for the same reason as above: this sits inside a
                      // Card already, and <EmptyState> would add a second one.
                      <div className="py-12 text-center">
                        <p className="font-display text-base font-medium text-fg">
                          لا توجد مقاطع مُقيَّمة بعد
                        </p>
                        <p className="mt-2 text-sm text-muted">
                          أول ما يتقيّم مقطع، هيظهر ترتيب أقوى المقاطع هنا.
                        </p>
                      </div>
                    )}
                  </CardBody>
                </Card>
              </RevealOnScroll>

              <RevealOnScroll delay={0.08}>
                <AiInsightCard insights={insights} title="رؤى الذكاء الاصطناعي" href="/pipeline" />
              </RevealOnScroll>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

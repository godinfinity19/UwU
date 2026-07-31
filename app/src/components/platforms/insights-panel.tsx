'use client'

import { useEffect, useState } from 'react'
import { Award, BarChart3, Clock3, Eye, Heart, LineChart, Loader2, MessageCircle, PieChart, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { BestTimeSlot, PlatformId, PlatformInsights, PostInsight } from '@/lib/platforms/types'
import { AreaTrend, DonutChart, type DonutSlice, type TrendPoint } from '@/components/charts/lazy'
import { CHART } from '@/components/charts/theme'

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']

const fmt = (n: number | null): string =>
  n == null ? '—' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const hourAr = (h: number): string => `${((h + 11) % 12) + 1} ${h < 12 ? 'ص' : 'م'}`

const CAIRO_MMDD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', month: '2-digit', day: '2-digit' })

/**
 * The per-post timeline (API is newest-first, so it is reversed to read
 * left→right), measured on **whatever the platform actually reports**.
 *
 * Views where they exist, total engagement where they do not. Facebook has no
 * impressions metric at all any more, so a views-only chart rendered an empty
 * tile for a page with a quarter of a million followers and months of real
 * likes, comments and shares. The unit is returned alongside the points so the
 * tile can name what it is charting instead of always claiming "views".
 */
type Trend = { points: TrendPoint[]; unitAr: string; titleAr: string }

function buildTrend(posts: PostInsight[]): Trend {
  const stamp = (p: PostInsight, i: number) =>
    p.publishedAt ? CAIRO_MMDD.format(new Date(p.publishedAt)).replace('-', '/') : `#${i + 1}`

  const withViews = posts.filter((p) => p.views != null)
  if (withViews.length >= 2) {
    return {
      points: withViews
        .slice()
        .reverse()
        .map((p, i) => ({ label: stamp(p, i), value: p.views ?? 0 })),
      unitAr: ' مشاهدة',
      titleAr: 'مشاهدات',
    }
  }

  const withEngagement = posts.filter(
    (p) => p.likes != null || p.comments != null || p.shares != null,
  )
  return {
    points: withEngagement
      .slice()
      .reverse()
      .map((p, i) => ({
        label: stamp(p, i),
        value: (p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0),
      })),
    unitAr: ' تفاعل',
    titleAr: 'تفاعل',
  }
}

type StatTone = 'brand' | 'neutral' | 'success'

/**
 * Icon-well fills. The system runs an accent PAIR, so the two headline tiles
 * take the gradients — info blue→cyan and primary violet — while the neutral
 * tile stays on the flat sidenav-button tile with a quiet glyph.
 */
const STAT_TONE: Record<StatTone, string> = {
  brand: 'bg-gradient-info text-white',
  neutral: 'bg-card2 text-muted-strong',
  success: 'bg-gradient-brand text-white',
}

/**
 * KPI tile: gradient icon well + tabular value + muted label. Nested inside the
 * drawer, so it takes the card material without a second glowing ring.
 */
function StatTile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: StatTone }) {
  return (
    <div className="card card-static border-border/40 flex min-w-0 flex-1 flex-col p-4">
      <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-button', STAT_TONE[tone])}>
        {icon}
      </span>
      {/* The `.ltr` run stays on an inline span so the tile keeps the Arabic
          label's alignment. */}
      <p className="tnum mt-3 min-w-0 truncate text-base font-medium leading-tight text-fg sm:text-lg">
        <span className="ltr">{value}</span>
      </p>
      <p className="mt-1 truncate text-xs text-muted">{label}</p>
    </div>
  )
}

/** Wrapper for a mini chart, with a small captioned header. */
function ChartTile({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="card card-static border-border/40 min-w-0 p-4">
      <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-fg">
        {icon}
        {title}
      </p>
      {children}
    </div>
  )
}

function PostRow({ post, badge }: { post: PostInsight; badge?: string }) {
  // The thumbnail is this app's product photography — the one element that
  // carries the product shadow.
  const inner = (
    <div className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-card2/70">
      {post.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.thumbnailUrl}
          alt=""
          className="h-10 w-16 shrink-0 rounded-md object-cover shadow-product"
        />
      ) : (
        <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-md bg-card2 text-muted">
          <BarChart3 className="h-4 w-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {badge && (
            <span className="shrink-0 rounded-pill border border-warning/40 bg-warning-fill/10 px-2 py-0.5 text-xs text-warning">
              {badge}
            </span>
          )}
          <p className="truncate text-sm text-fg">{post.title ?? 'بدون عنوان'}</p>
        </div>
        {/* The row itself stays in the RTL flow so it lines up with the Arabic
            title above it; only each numeric run is isolated LTR. */}
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
          <span className="inline-flex min-w-0 items-center gap-1"><Eye className="h-3.5 w-3.5 shrink-0" /> <span className="ltr tnum">{fmt(post.views)}</span></span>
          <span className="inline-flex min-w-0 items-center gap-1"><Heart className="h-3.5 w-3.5 shrink-0" /> <span className="ltr tnum">{fmt(post.likes)}</span></span>
          <span className="inline-flex min-w-0 items-center gap-1"><MessageCircle className="h-3.5 w-3.5 shrink-0" /> <span className="ltr tnum">{fmt(post.comments)}</span></span>
        </div>
      </div>
    </div>
  )
  return post.url ? (
    <a href={post.url} target="_blank" rel="noreferrer" className="block">
      {inner}
    </a>
  ) : (
    inner
  )
}

/** Ranked slots as chips — the best one is the one filled with the info
 *  gradient, the system's selected state. */
function BestTimes({ slots, basis }: { slots: BestTimeSlot[]; basis: string }) {
  return (
    <div>
      <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-fg">
        <Clock3 className="h-4 w-4 shrink-0 text-brand-dark" /> أفضل أوقات النشر (توقيت القاهرة)
      </p>
      <div className="flex flex-wrap gap-2">
        {slots.map((s, i) => (
          <span key={`${s.weekday}-${s.hour}`} data-selected={i === 0} className="chip text-muted-strong">
            {WEEKDAYS_AR[s.weekday]} <span className="ltr">{hourAr(s.hour)}</span>
          </span>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">{basis}</p>
    </div>
  )
}

/**
 * Session-lived, per-platform insights cache. Keyed by the 5 platform ids, so
 * the map is naturally bounded — reopening a drawer paints the last data
 * instantly instead of re-showing a spinner. It survives drawer close/reopen
 * because it lives at module scope, outside the component tree.
 */
const insightsCache = new Map<PlatformId, PlatformInsights>()
/** De-dupes concurrent fetches for the same platform (e.g. rapid reopen). */
const inflight = new Map<PlatformId, Promise<PlatformInsights>>()

/** Fetch fresh insights, throwing a user-facing Arabic message on failure. */
async function fetchInsights(platform: PlatformId): Promise<PlatformInsights> {
  const res = await fetch(`/api/connections/${platform}/insights`, { cache: 'no-store' })
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok || body == null) {
    const msg = (body as { error?: string } | null)?.error
    throw new Error(msg ?? 'تعذّر جلب التحليلات.')
  }
  return body as PlatformInsights
}

/** Fetch through the inflight map so parallel opens share one request + cache write. */
function loadInsights(platform: PlatformId): Promise<PlatformInsights> {
  const existing = inflight.get(platform)
  if (existing) return existing
  const promise = fetchInsights(platform)
    .then((insights) => {
      insightsCache.set(platform, insights)
      return insights
    })
    .finally(() => inflight.delete(platform))
  inflight.set(platform, promise)
  return promise
}

/**
 * Live insights body. Paints cached data instantly on reopen (stale-while-
 * revalidate): the cache is read synchronously on mount, then a background
 * fetch refreshes it. Only shows the spinner on the very first open.
 */
export function InsightsPanel({ platform }: { platform: PlatformId }) {
  const [data, setData] = useState<PlatformInsights | null>(() => insightsCache.get(platform) ?? null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    // Paint whatever the cache holds now (covers a platform switch on the same mount).
    setData(insightsCache.get(platform) ?? null)
    setError(null)
    // Revalidate in the background; loadInsights de-dupes if a fetch is inflight.
    loadInsights(platform)
      .then((fresh) => {
        if (alive) setData(fresh)
      })
      .catch((e: unknown) => {
        if (!alive) return
        // Keep any cached data visible; only surface an error when there's nothing to show.
        if (!insightsCache.has(platform)) {
          setError(e instanceof Error ? e.message : 'تعذّر الاتصال بالخادم.')
        }
      })
    return () => {
      alive = false
    }
  }, [platform])

  if (error) {
    return (
      <p className="rounded-xl border border-danger/40 bg-danger-fill/10 px-4 py-3 text-sm text-danger">
        {error}
      </p>
    )
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-sm">جارٍ جمع التحليلات من المنصة…</span>
      </div>
    )
  }

  // Charts are built only from real post metrics — no fabricated series.
  const trend = buildTrend(data.recentPosts)
  const totalLikes = data.recentPosts.reduce((s, p) => s + (p.likes ?? 0), 0)
  const totalComments = data.recentPosts.reduce((s, p) => s + (p.comments ?? 0), 0)
  const totalShares = data.recentPosts.reduce((s, p) => s + (p.shares ?? 0), 0)
  const totalEngagement = totalLikes + totalComments + totalShares
  /* Shares only become a slice when the platform reports them — a permanent
     zero-width wedge in the legend is a metric the reader keeps re-reading. */
  const engagementSlices: DonutSlice[] = [
    { label: 'إعجابات', value: totalLikes, color: CHART.brand },
    { label: 'تعليقات', value: totalComments, color: CHART.sky },
    ...(totalShares > 0 ? [{ label: 'مشاركات', value: totalShares, color: CHART.violet }] : []),
  ]

  return (
    <div className="space-y-6">
      <div className="flex gap-3">
        <StatTile icon={<TrendingUp className="h-4 w-4" />} label="متابعون" value={fmt(data.totals.followers)} tone="brand" />
        {/* The middle tile reports the platform's own currency. Facebook has no
            impressions metric to give, so it showed a permanent «—» beside two
            real numbers, which reads as a broken tile rather than as an absent
            metric. When views are unavailable it becomes total engagement, and
            the LABEL changes with the value — never a number under the wrong
            word. */}
        {data.totals.views !== null ? (
          <StatTile icon={<Eye className="h-4 w-4" />} label="مشاهدات" value={fmt(data.totals.views)} tone="neutral" />
        ) : (
          <StatTile
            icon={<Heart className="h-4 w-4" />}
            label={`تفاعل آخر ${data.recentPosts.length} منشورًا`}
            value={fmt(totalEngagement)}
            tone="neutral"
          />
        )}
        <StatTile icon={<BarChart3 className="h-4 w-4" />} label="منشورات" value={fmt(data.totals.posts)} tone="success" />
      </div>

      {(trend.points.length >= 2 || totalEngagement > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {trend.points.length >= 2 && (
            <ChartTile
              title={`${trend.titleAr} آخر ${trend.points.length} منشورًا`}
              icon={<LineChart className="h-4 w-4 shrink-0 text-brand-dark" />}
            >
              <AreaTrend data={trend.points} color={CHART.brandLight} height={120} showAxis={false} valueSuffix={trend.unitAr} />
            </ChartTile>
          )}
          {totalEngagement > 0 && (
            <ChartTile title="تكوين التفاعل" icon={<PieChart className="h-4 w-4 shrink-0 text-brand-dark" />}>
              <DonutChart data={engagementSlices} centerValue={fmt(totalEngagement)} centerLabel="تفاعل" />
            </ChartTile>
          )}
        </div>
      )}

      {(data.bestOfWeek || data.bestOfMonth) && (
        <div>
          <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-fg">
            <Award className="h-4 w-4 shrink-0 text-warning" /> الأفضل أداءً
          </p>
          <div className="card card-static border-border/40 divide-y divide-divider/20 overflow-hidden">
            {data.bestOfWeek && <PostRow post={data.bestOfWeek} badge="الأسبوع" />}
            {data.bestOfMonth && data.bestOfMonth.id !== data.bestOfWeek?.id && (
              <PostRow post={data.bestOfMonth} badge="الشهر" />
            )}
          </div>
        </div>
      )}

      <BestTimes slots={data.bestTimes} basis={data.bestTimesBasisAr} />

      {data.recentPosts.length > 0 && (
        <div>
          <p className="mb-3 text-sm font-medium text-fg">آخر المنشورات</p>
          <div className="card card-static border-border/40 max-h-64 divide-y divide-divider/20 overflow-y-auto">
            {data.recentPosts.slice(0, 10).map((p) => (
              <PostRow key={p.id} post={p} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

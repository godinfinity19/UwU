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

/** Views across recent uploads as a left→right timeline (API is newest-first). */
function buildViewsTrend(posts: PostInsight[]): TrendPoint[] {
  return posts
    .filter((p) => p.views != null)
    .slice()
    .reverse()
    .map((p, i) => ({
      label: p.publishedAt ? CAIRO_MMDD.format(new Date(p.publishedAt)).replace('-', '/') : `#${i + 1}`,
      value: p.views ?? 0,
    }))
}

type StatTone = 'brand' | 'neutral' | 'success'

/**
 * Icon-chip tints. There is exactly one accent, so only the primary tile wears
 * Action Blue; the others stay on the pearl surface with an ink or status-tone
 * glyph (status colour is allowed on a small icon, never as a large fill).
 */
const STAT_TONE: Record<StatTone, string> = {
  brand: 'bg-brand-soft text-brand',
  neutral: 'bg-card text-muted-strong',
  success: 'bg-card text-success',
}

/** KPI tile: icon chip + tabular value + muted label, on a hairline surface. */
function StatTile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: StatTone }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col rounded-card border border-border bg-card2 p-4">
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md', STAT_TONE[tone])}>
        {icon}
      </span>
      <p className="ltr tnum mt-3 min-w-0 truncate text-base font-semibold leading-tight text-fg sm:text-lg">
        {value}
      </p>
      <p className="mt-1 truncate text-xs text-muted">{label}</p>
    </div>
  )
}

/** Hairline wrapper for a mini chart, with a small captioned header. */
function ChartTile({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-card border border-border bg-card2 p-4">
      <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-fg">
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
    <div className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-card2">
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
            <span className="shrink-0 rounded-pill border border-border px-2 py-0.5 text-xs text-warning">
              {badge}
            </span>
          )}
          <p className="truncate text-sm text-fg">{post.title ?? 'بدون عنوان'}</p>
        </div>
        <div className="ltr mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
          <span className="inline-flex min-w-0 items-center gap-1"><Eye className="h-3.5 w-3.5 shrink-0" /> {fmt(post.views)}</span>
          <span className="inline-flex min-w-0 items-center gap-1"><Heart className="h-3.5 w-3.5 shrink-0" /> {fmt(post.likes)}</span>
          <span className="inline-flex min-w-0 items-center gap-1"><MessageCircle className="h-3.5 w-3.5 shrink-0" /> {fmt(post.comments)}</span>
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

/** Ranked slots as chips — the best one is marked with the Action Blue selected
 *  border, never a filled pill. */
function BestTimes({ slots, basis }: { slots: BestTimeSlot[]; basis: string }) {
  return (
    <div>
      <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-fg">
        <Clock3 className="h-4 w-4 shrink-0 text-brand" /> أفضل أوقات النشر (توقيت القاهرة)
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
      <p className="rounded-md border border-border bg-card2 px-4 py-3 text-sm text-danger">{error}</p>
    )
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-sm">بنجمع التحليلات من المنصة…</span>
      </div>
    )
  }

  // Charts are built only from real post metrics — no fabricated series.
  const viewsTrend = buildViewsTrend(data.recentPosts)
  const totalLikes = data.recentPosts.reduce((s, p) => s + (p.likes ?? 0), 0)
  const totalComments = data.recentPosts.reduce((s, p) => s + (p.comments ?? 0), 0)
  const totalEngagement = totalLikes + totalComments
  const engagementSlices: DonutSlice[] = [
    { label: 'إعجابات', value: totalLikes, color: CHART.danger },
    { label: 'تعليقات', value: totalComments, color: CHART.sky },
  ]

  return (
    <div className="space-y-6">
      <div className="flex gap-3">
        <StatTile icon={<TrendingUp className="h-4 w-4" />} label="متابعون" value={fmt(data.totals.followers)} tone="brand" />
        <StatTile icon={<Eye className="h-4 w-4" />} label="مشاهدات" value={fmt(data.totals.views)} tone="neutral" />
        <StatTile icon={<BarChart3 className="h-4 w-4" />} label="منشورات" value={fmt(data.totals.posts)} tone="success" />
      </div>

      {(viewsTrend.length >= 2 || totalEngagement > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {viewsTrend.length >= 2 && (
            <ChartTile title={`مشاهدات آخر ${viewsTrend.length} منشور`} icon={<LineChart className="h-4 w-4 shrink-0 text-brand" />}>
              <AreaTrend data={viewsTrend} color={CHART.sky} height={120} showAxis={false} valueSuffix=" مشاهدة" />
            </ChartTile>
          )}
          {totalEngagement > 0 && (
            <ChartTile title="تكوين التفاعل" icon={<PieChart className="h-4 w-4 shrink-0 text-brand" />}>
              <DonutChart data={engagementSlices} centerValue={fmt(totalEngagement)} centerLabel="تفاعل" />
            </ChartTile>
          )}
        </div>
      )}

      {(data.bestOfWeek || data.bestOfMonth) && (
        <div>
          <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Award className="h-4 w-4 shrink-0 text-warning" /> الأفضل أداءً
          </p>
          <div className="divide-y divide-divider overflow-hidden rounded-card border border-border">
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
          <p className="mb-3 text-sm font-semibold text-fg">آخر المنشورات</p>
          <div className="max-h-64 divide-y divide-divider overflow-y-auto rounded-card border border-border">
            {data.recentPosts.slice(0, 10).map((p) => (
              <PostRow key={p.id} post={p} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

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

type StatTone = 'brand' | 'sky' | 'success'

const STAT_TONE: Record<StatTone, string> = {
  brand: 'bg-brand-soft text-brand',
  sky: 'bg-brand-sky/10 text-brand-sky',
  success: 'bg-success/10 text-success',
}

/** KpiCard-like tile: tinted icon square + tabular value + muted label. */
function StatTile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: StatTone }) {
  return (
    <div className="input-glass flex min-w-0 flex-1 flex-col rounded-xl border border-border p-3">
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', STAT_TONE[tone])}>{icon}</span>
      <p className="ltr tnum mt-2 min-w-0 truncate text-base font-bold leading-tight text-fg sm:text-lg">{value}</p>
      <p className="mt-1 truncate text-[10px] text-muted">{label}</p>
    </div>
  )
}

/** Bordered wrapper for a mini chart, with a small captioned header. */
function ChartTile({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="input-glass min-w-0 rounded-xl border border-border p-3">
      <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-fg">
        {icon}
        {title}
      </p>
      {children}
    </div>
  )
}

function PostRow({ post, badge }: { post: PostInsight; badge?: string }) {
  const inner = (
    <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-white/5">
      {post.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={post.thumbnailUrl} alt="" className="h-10 w-16 shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-md bg-white/5 text-muted">
          <BarChart3 className="h-4 w-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {badge && (
            <span className="shrink-0 rounded-full bg-warning/15 px-1.5 py-0.5 text-[9px] font-bold text-warning">
              {badge}
            </span>
          )}
          <p className="truncate text-[11px] font-medium text-fg">{post.title ?? 'بدون عنوان'}</p>
        </div>
        <div className="ltr mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted">
          <span className="inline-flex min-w-0 items-center gap-0.5"><Eye className="h-3 w-3 shrink-0" /> {fmt(post.views)}</span>
          <span className="inline-flex min-w-0 items-center gap-0.5"><Heart className="h-3 w-3 shrink-0" /> {fmt(post.likes)}</span>
          <span className="inline-flex min-w-0 items-center gap-0.5"><MessageCircle className="h-3 w-3 shrink-0" /> {fmt(post.comments)}</span>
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

function BestTimes({ slots, basis }: { slots: BestTimeSlot[]; basis: string }) {
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-fg">
        <Clock3 className="h-3.5 w-3.5 text-brand" /> أفضل أوقات النشر (توقيت القاهرة)
      </p>
      <div className="flex flex-wrap gap-1.5">
        {slots.map((s, i) => (
          <span
            key={`${s.weekday}-${s.hour}`}
            className={cn(
              'rounded-full px-2.5 py-1 text-[10px] font-semibold',
              i === 0 ? 'bg-brand text-white' : 'bg-brand-soft text-brand',
            )}
          >
            {WEEKDAYS_AR[s.weekday]} <span className="ltr">{hourAr(s.hour)}</span>
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-[10px] text-muted">{basis}</p>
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
    return <p className="rounded-lg bg-danger/10 px-3 py-2 text-[11px] text-danger">{error}</p>
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-xs">بنجمع التحليلات من المنصة…</span>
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
    <div className="space-y-4">
      <div className="flex gap-2">
        <StatTile icon={<TrendingUp className="h-4 w-4" />} label="متابعون" value={fmt(data.totals.followers)} tone="brand" />
        <StatTile icon={<Eye className="h-4 w-4" />} label="مشاهدات" value={fmt(data.totals.views)} tone="sky" />
        <StatTile icon={<BarChart3 className="h-4 w-4" />} label="منشورات" value={fmt(data.totals.posts)} tone="success" />
      </div>

      {(viewsTrend.length >= 2 || totalEngagement > 0) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {viewsTrend.length >= 2 && (
            <ChartTile title={`مشاهدات آخر ${viewsTrend.length} منشور`} icon={<LineChart className="h-3.5 w-3.5 text-brand-sky" />}>
              <AreaTrend data={viewsTrend} color={CHART.sky} height={120} showAxis={false} valueSuffix=" مشاهدة" />
            </ChartTile>
          )}
          {totalEngagement > 0 && (
            <ChartTile title="تكوين التفاعل" icon={<PieChart className="h-3.5 w-3.5 text-brand" />}>
              <DonutChart data={engagementSlices} centerValue={fmt(totalEngagement)} centerLabel="تفاعل" />
            </ChartTile>
          )}
        </div>
      )}

      {(data.bestOfWeek || data.bestOfMonth) && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-fg">
            <Award className="h-3.5 w-3.5 text-warning" /> الأفضل أداءً
          </p>
          <div className="divide-y divide-border rounded-lg border border-border">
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
          <p className="mb-1 text-[11px] font-semibold text-fg">آخر المنشورات</p>
          <div className="max-h-52 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {data.recentPosts.slice(0, 10).map((p) => (
              <PostRow key={p.id} post={p} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

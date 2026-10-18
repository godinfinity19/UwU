import type { BestTimeSlot, PostInsight } from '../types'

/**
 * Best-posting-time math — pure functions, no I/O (Constitution §3: side effects
 * live at the edges). All buckets use Africa/Cairo wall-clock time because that
 * is the audience the owner publishes for.
 */

const CAIRO_TIME_ZONE = 'Africa/Cairo'
/** Laplace smoothing weight: buckets with 1 lucky post shouldn't dominate. */
const SMOOTHING_K = 2
/** Below this many usable posts the estimate is noise — use the heuristic. */
const MIN_POSTS_FOR_DATA = 8
const TOP_SLOTS = 5
const MAX_SCORE = 100

/** Evenings heuristic for Egypt: Thu–Sat (weekday 4–6) 19:00–22:00 Cairo. */
const DEFAULT_EVENING_SLOTS: BestTimeSlot[] = [
  { weekday: 5, hour: 20, score: 90 },
  { weekday: 4, hour: 21, score: 85 },
  { weekday: 6, hour: 20, score: 80 },
  { weekday: 5, hour: 19, score: 75 },
  { weekday: 4, hour: 22, score: 70 },
]

const DEFAULT_BASIS_AR =
  'Default schedule — not enough data yet; improves automatically with every post'

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

type CairoSlot = { weekday: number; hour: number }

/** Extract (weekday, hour) of an ISO timestamp in Cairo wall-clock time. */
function toCairoSlot(publishedAt: string): CairoSlot | null {
  const date = new Date(publishedAt)
  if (Number.isNaN(date.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TIME_ZONE,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date)
  const weekday = WEEKDAY_INDEX[parts.find((p) => p.type === 'weekday')?.value ?? '']
  const hour = Number(parts.find((p) => p.type === 'hour')?.value)
  if (weekday === undefined || !Number.isInteger(hour) || hour < 0 || hour > 23) return null
  return { weekday, hour }
}

type DataPoint = CairoSlot & { value: number }

function collectDataPoints(
  posts: PostInsight[],
  metric: (post: PostInsight) => number | null,
): DataPoint[] {
  const points: DataPoint[] = []
  for (const post of posts) {
    if (!post.publishedAt) continue
    const value = metric(post)
    if (value === null || !Number.isFinite(value)) continue
    const slot = toCairoSlot(post.publishedAt)
    if (!slot) continue
    points.push({ ...slot, value })
  }
  return points
}

/**
 * Recommend the top posting times from real post performance.
 *
 * Buckets posts by (weekday, hour) in Cairo, scores each bucket by mean
 * engagementRate with Laplace smoothing toward the global mean (K=2), then
 * normalizes to 0–100. Views are the metric fallback when engagement rates are
 * unavailable (kept dataset-wide so units never mix inside one mean). With
 * fewer than 8 usable posts it returns the default evenings heuristic.
 */
export function computeBestTimes(
  posts: PostInsight[],
  nicheDefault?: BestTimeSlot[],
): { slots: BestTimeSlot[]; basisAr: string } {
  /**
   * Three tiers, tried whole-dataset at a time so units never mix inside one
   * mean. The third exists because Facebook has **no** views metric at all —
   * Meta removed page/post impressions — so without it every Facebook page in
   * the product fell through to the Egyptian evenings heuristic and was told its
   * own posting history was "not enough data", while sitting on months of real
   * likes, comments and shares.
   */
  const TIERS: Array<{ metric: (p: PostInsight) => number | null; basis: string }> = [
    { metric: (p) => p.engagementRate, basis: 'engagement per 1,000 views' },
    { metric: (p) => p.views, basis: 'view count' },
    {
      metric: (p) =>
        p.likes === null && p.comments === null && p.shares === null
          ? null
          : (p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0),
      basis: 'total engagement (likes + comments + shares)',
    },
  ]

  let points: DataPoint[] = []
  let basisMetric = ''
  for (const tier of TIERS) {
    points = collectDataPoints(posts, tier.metric)
    basisMetric = tier.basis
    if (points.length >= MIN_POSTS_FOR_DATA) break
  }
  if (points.length < MIN_POSTS_FOR_DATA) {
    return { slots: nicheDefault ?? DEFAULT_EVENING_SLOTS, basisAr: DEFAULT_BASIS_AR }
  }

  const globalMean = points.reduce((sum, p) => sum + p.value, 0) / points.length
  const buckets = new Map<number, { sum: number; count: number }>()
  for (const point of points) {
    const key = point.weekday * 24 + point.hour
    const bucket = buckets.get(key) ?? { sum: 0, count: 0 }
    bucket.sum += point.value
    bucket.count += 1
    buckets.set(key, bucket)
  }

  const scored = Array.from(buckets.entries(), ([key, bucket]) => ({
    weekday: Math.floor(key / 24),
    hour: key % 24,
    raw: (bucket.sum + globalMean * SMOOTHING_K) / (bucket.count + SMOOTHING_K),
  }))
  const maxRaw = Math.max(...scored.map((s) => s.raw))

  const slots: BestTimeSlot[] = scored
    .map(({ weekday, hour, raw }) => ({
      weekday,
      hour,
      score: maxRaw > 0 ? Math.round((raw / maxRaw) * MAX_SCORE) : 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_SLOTS)

  return {
    slots,
    basisAr: `Calculated from last ${points.length} posts — ${basisMetric}`,
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Highest-performing post published within the last `withinDays` days.
 * Comparison tiers (never mix units in one comparison): engagementRate, then
 * views, then likes+comments — so platforms without view counts (e.g. Facebook
 * pages) still get a meaningful "best post".
 */
export function pickBestPost(
  posts: PostInsight[],
  withinDays: number,
  now: Date = new Date(),
): PostInsight | null {
  const cutoff = now.getTime() - withinDays * DAY_MS
  const recent = posts.filter((post) => {
    const t = post.publishedAt ? Date.parse(post.publishedAt) : Number.NaN
    return Number.isFinite(t) && t >= cutoff
  })

  const tiers: Array<(post: PostInsight) => number | null> = [
    (post) => post.engagementRate,
    (post) => post.views,
    (post) =>
      post.likes === null && post.comments === null && post.shares === null
        ? null
        : (post.likes ?? 0) + (post.comments ?? 0) + (post.shares ?? 0),
  ]

  for (const metric of tiers) {
    let best: PostInsight | null = null
    let bestValue = Number.NEGATIVE_INFINITY
    for (const post of recent) {
      const value = metric(post)
      if (value !== null && Number.isFinite(value) && value > bestValue) {
        best = post
        bestValue = value
      }
    }
    if (best) return best
  }
  return null
}

import { z } from 'zod'
import { UserFacingError } from '@/lib/errors'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { SECRET_KEYS, getSecret } from '@/lib/secrets'
import type { InsightsAdapter, PlatformInsights, PostInsight } from '../types'
import { computeBestTimes, pickBestPost } from './best-time'

/**
 * Facebook Page insights adapter — Graph API with the org's Page token.
 *
 * ## Views are not available, and that is Meta's decision, not a gap here
 *
 * Probed against the live API with a valid Page token carrying
 * `pages_read_engagement` + `pages_read_user_content`:
 *
 *     post_impressions        → (#100) The value must be a valid insights metric
 *     page_impressions        → (#100) The value must be a valid insights metric
 *     page_posts_impressions  → (#100) The value must be a valid insights metric
 *     post_video_views        → []      (empty series, including for Reels)
 *     page_video_views        → []
 *
 * So `views` stays `null` for every Facebook post — permanently, until Meta
 * restores a metric. What IS available is the engagement the page actually gets:
 * likes, comments and shares, and they are substantial (thousands per post).
 * Everything downstream therefore ranks and charts on **engagement**, because a
 * panel that can only chart views renders empty for a page with 230k followers,
 * which is how this looked before.
 *
 * ## `.limit(0)` on the summary edges is load-bearing
 *
 * `likes.summary(true)` alone makes Graph return the liker LIST as well as the
 * count — a large payload this adapter reads nothing from, on every post, on
 * every refresh. `.limit(0)` asks for the summary and no rows, which is both the
 * count we want and a fraction of the bytes.
 */

const GRAPH_BASE = 'https://graph.facebook.com/v25.0'
const POSTS_LIMIT = 25
const HTTP_TIMEOUT_MS = 10_000
const TITLE_MAX_CHARS = 80
/** Graph error code for expired/invalidated access tokens. */
const GRAPH_CODE_TOKEN_EXPIRED = 190

// ── API response shapes (only the fields we consume) ───────────────────────

const graphErrorSchema = z.object({
  error: z.object({ code: z.number().optional(), type: z.string().optional() }).optional(),
})

const pageSchema = z.object({
  followers_count: z.number().optional(),
  fan_count: z.number().optional(),
})

const summarySchema = z.object({
  summary: z.object({ total_count: z.number().optional() }).optional(),
})

const postsSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        message: z.string().optional(),
        created_time: z.string().optional(),
        permalink_url: z.string().optional(),
        full_picture: z.string().optional(),
        likes: summarySchema.optional(),
        comments: summarySchema.optional(),
        /* `shares` is a bare count, not a summary edge — a different shape from
           its two neighbours, and absent entirely on posts with no shares. */
        shares: z.object({ count: z.number().optional() }).optional(),
      }),
    )
    .optional(),
  /* `summary=total_count` on the edge itself — the page's lifetime published
     count, which is the only place Graph still offers it. */
  summary: z.object({ total_count: z.number().optional() }).optional(),
})

// ── Helpers ─────────────────────────────────────────────────────────────────

async function fetchGraphJson<T>(
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<T> {
  const query = new URLSearchParams(params)
  const res = await resilientFetch(`${GRAPH_BASE}/${path}?${query.toString()}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  })
  const body: unknown = await res.json().catch(() => null)

  if (!res.ok) {
    const graphError = graphErrorSchema.safeParse(body)
    const code = graphError.success ? graphError.data.error?.code : undefined
    if (res.status === 401 || code === GRAPH_CODE_TOKEN_EXPIRED) {
      throw new UserFacingError('Facebook token expired — please reconnect with a fresh token')
    }
    throw new Error(`facebook graph ${path} responded ${res.status} (code ${code ?? '?'})`)
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new Error(`facebook graph ${path}: unexpected response shape`)
  return parsed.data
}

function truncateTitle(message: string | undefined): string | null {
  if (!message) return null
  return message.length > TITLE_MAX_CHARS ? `${message.slice(0, TITLE_MAX_CHARS)}…` : message
}

// ── Adapter ─────────────────────────────────────────────────────────────────

export const fetchFacebookInsights: InsightsAdapter = async (
  orgId: string,
): Promise<PlatformInsights> => {
  const [pageId, pageToken] = await Promise.all([
    getSecret(orgId, SECRET_KEYS.facebookPageId),
    getSecret(orgId, SECRET_KEYS.facebookPageToken),
  ])
  if (!pageId || !pageToken) throw new UserFacingError('Connect Facebook first')

  /**
   * `allSettled`, not `all`.
   *
   * The two calls are independent, and they fail independently: the page fields
   * need `pages_read_engagement` while the posts edge also wants
   * `pages_read_user_content`. Under `Promise.all` a permission missing on ONE of
   * them threw away the other's data too, so a token that could read 230k
   * followers rendered a completely empty panel. Partial beats nothing, as long
   * as the missing half is visibly missing rather than silently zero.
   */
  const [pageResult, postsResult] = await Promise.allSettled([
    fetchGraphJson(
      pageId,
      { fields: 'followers_count,fan_count', access_token: pageToken },
      pageSchema,
    ),
    fetchGraphJson(
      `${pageId}/published_posts`,
      {
        fields:
          'id,message,created_time,permalink_url,full_picture,likes.summary(true).limit(0),comments.summary(true).limit(0),shares',
        limit: String(POSTS_LIMIT),
        summary: 'total_count',
        access_token: pageToken,
      },
      postsSchema,
    ),
  ])

  /* If BOTH failed there is nothing to show, so the first error is re-thrown
     rather than swallowed into an empty panel — a `UserFacingError` keeps its
     actionable text, anything else becomes a 500 with the detail in the log. */
  if (pageResult.status === 'rejected' && postsResult.status === 'rejected') {
    throw pageResult.reason
  }

  const page = pageResult.status === 'fulfilled' ? pageResult.value : null
  const posts = postsResult.status === 'fulfilled' ? postsResult.value : null

  const recentPosts: PostInsight[] = (posts?.data ?? []).map((post) => ({
    id: post.id,
    title: truncateTitle(post.message),
    url: post.permalink_url ?? null,
    thumbnailUrl: post.full_picture ?? null,
    publishedAt: post.created_time ?? null,
    // Not a gap — Meta no longer serves an impressions metric for Pages. See the
    // probe results in this file's header.
    views: null,
    likes: post.likes?.summary?.total_count ?? null,
    comments: post.comments?.summary?.total_count ?? null,
    shares: post.shares?.count ?? null,
    engagementRate: null, // no views ⇒ the per-1000-views rate is undefined
  }))

  const bestTimes = computeBestTimes(recentPosts)
  return {
    platform: 'facebook',
    fetchedAt: new Date().toISOString(),
    totals: {
      followers: page?.followers_count ?? page?.fan_count ?? null,
      views: null,
      posts: posts?.summary?.total_count ?? null,
    },
    recentPosts,
    bestOfWeek: pickBestPost(recentPosts, 7),
    bestOfMonth: pickBestPost(recentPosts, 30),
    bestTimes: bestTimes.slots,
    bestTimesBasisAr: bestTimes.basisAr,
  }
}

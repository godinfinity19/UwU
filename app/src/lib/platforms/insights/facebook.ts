import { z } from 'zod'
import { UserFacingError } from '@/lib/errors'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { SECRET_KEYS, getSecret } from '@/lib/secrets'
import type { InsightsAdapter, PlatformInsights, PostInsight } from '../types'
import { computeBestTimes, pickBestPost } from './best-time'

/**
 * Facebook Page insights adapter — Graph API with the org's page token.
 * Post *views* need extra permissions (page video insights), so views stay
 * null in v1 and best-times falls back to its heuristic when engagement rates
 * can't be derived.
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
      }),
    )
    .optional(),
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
      throw new UserFacingError('توكن فيسبوك انتهى — أعد الربط بتوكن جديد')
    }
    throw new Error(`facebook graph ${path} responded ${res.status} (code ${code ?? '؟'})`)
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
  if (!pageId || !pageToken) throw new UserFacingError('اربط فيسبوك أولًا')

  // Page fields and published posts have no data dependency — fetch in parallel.
  const [page, posts] = await Promise.all([
    fetchGraphJson(
      pageId,
      { fields: 'followers_count,fan_count', access_token: pageToken },
      pageSchema,
    ),
    fetchGraphJson(
      `${pageId}/published_posts`,
      {
        fields:
          'id,message,created_time,permalink_url,full_picture,likes.summary(true),comments.summary(true)',
        limit: String(POSTS_LIMIT),
        access_token: pageToken,
      },
      postsSchema,
    ),
  ])

  const recentPosts: PostInsight[] = (posts.data ?? []).map((post) => ({
    id: post.id,
    title: truncateTitle(post.message),
    url: post.permalink_url ?? null,
    thumbnailUrl: post.full_picture ?? null,
    publishedAt: post.created_time ?? null,
    views: null, // page post views need extra permissions — left null in v1
    likes: post.likes?.summary?.total_count ?? null,
    comments: post.comments?.summary?.total_count ?? null,
    engagementRate: null, // no views ⇒ rate is undefined by contract
  }))

  const bestTimes = computeBestTimes(recentPosts)
  return {
    platform: 'facebook',
    fetchedAt: new Date().toISOString(),
    totals: {
      followers: page.followers_count ?? page.fan_count ?? null,
      views: null,
      posts: null,
    },
    recentPosts,
    bestOfWeek: pickBestPost(recentPosts, 7),
    bestOfMonth: pickBestPost(recentPosts, 30),
    bestTimes: bestTimes.slots,
    bestTimesBasisAr: bestTimes.basisAr,
  }
}

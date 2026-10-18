import { z } from 'zod'
import { UserFacingError } from '@/lib/errors'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { SECRET_KEYS, getSecret } from '@/lib/secrets'
import type { InsightsAdapter, PlatformInsights, PostInsight } from '../types'
import { computeBestTimes, pickBestPost } from './best-time'

/**
 * YouTube insights adapter — YouTube Data API v3 with the org's API key
 * (read-only scopes; publishing uses OAuth elsewhere). External JSON is zod
 * validated at the boundary (Constitution §5).
 */

const API_BASE = 'https://www.googleapis.com/youtube/v3'
const RECENT_UPLOADS_LIMIT = 20
const HTTP_TIMEOUT_MS = 10_000
const ENGAGEMENT_PER_VIEWS = 1000

// ── API response shapes (only the fields we consume) ───────────────────────

const channelsSchema = z.object({
  items: z
    .array(
      z.object({
        statistics: z
          .object({
            viewCount: z.string().optional(),
            subscriberCount: z.string().optional(),
            videoCount: z.string().optional(),
          })
          .optional(),
        contentDetails: z
          .object({
            relatedPlaylists: z.object({ uploads: z.string().optional() }).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
})

const playlistItemsSchema = z.object({
  items: z
    .array(z.object({ contentDetails: z.object({ videoId: z.string() }).optional() }))
    .optional(),
})

const videosSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z
          .object({
            title: z.string().optional(),
            publishedAt: z.string().optional(),
            thumbnails: z
              .object({ medium: z.object({ url: z.string().optional() }).optional() })
              .optional(),
          })
          .optional(),
        statistics: z
          .object({
            viewCount: z.string().optional(),
            likeCount: z.string().optional(),
            commentCount: z.string().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
})

// ── Helpers ─────────────────────────────────────────────────────────────────

/** YouTube returns counters as strings; anything unparsable becomes null. */
function toCount(value: string | undefined): number | null {
  if (value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

async function fetchYoutubeJson<T>(
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<T> {
  const query = new URLSearchParams(params)
  const res = await resilientFetch(`${API_BASE}/${path}?${query.toString()}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  })
  if (!res.ok) {
    // 400/403 = bad key / API not enabled / quota — the user can fix those.
    if (res.status === 400 || res.status === 403) {
      throw new UserFacingError(
        'YouTube rejected the request — check your API key and make sure YouTube Data API v3 is enabled.',
      )
    }
    throw new Error(`youtube ${path} responded ${res.status}`)
  }
  const parsed = schema.safeParse(await res.json())
  if (!parsed.success) throw new Error(`youtube ${path}: unexpected response shape`)
  return parsed.data
}

function computeEngagementRate(
  views: number | null,
  likes: number | null,
  comments: number | null,
): number | null {
  if (!views) return null
  const rate = (((likes ?? 0) + (comments ?? 0)) / views) * ENGAGEMENT_PER_VIEWS
  return Math.round(rate * 100) / 100
}

// ── Adapter ─────────────────────────────────────────────────────────────────

export const fetchYoutubeInsights: InsightsAdapter = async (
  orgId: string,
): Promise<PlatformInsights> => {
  const [apiKey, channelId] = await Promise.all([
    getSecret(orgId, SECRET_KEYS.youtubeDataApiKey),
    getSecret(orgId, SECRET_KEYS.youtubeChannelId),
  ])
  if (!apiKey || !channelId) {
    throw new UserFacingError('Connect YouTube first — API key and channel ID required')
  }

  const channels = await fetchYoutubeJson(
    'channels',
    { part: 'statistics,contentDetails', id: channelId, key: apiKey },
    channelsSchema,
  )
  const channel = channels.items?.[0]
  if (!channel) throw new UserFacingError('No channel found with this ID — check the channel ID.')

  const totals = {
    followers: toCount(channel.statistics?.subscriberCount),
    views: toCount(channel.statistics?.viewCount),
    posts: toCount(channel.statistics?.videoCount),
  }

  const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads
  const recentPosts = uploadsPlaylistId
    ? await fetchRecentVideos(uploadsPlaylistId, apiKey)
    : []

  const bestTimes = computeBestTimes(recentPosts)
  return {
    platform: 'youtube',
    fetchedAt: new Date().toISOString(),
    totals,
    recentPosts,
    bestOfWeek: pickBestPost(recentPosts, 7),
    bestOfMonth: pickBestPost(recentPosts, 30),
    bestTimes: bestTimes.slots,
    bestTimesBasisAr: bestTimes.basisAr,
  }
}

async function fetchRecentVideos(
  uploadsPlaylistId: string,
  apiKey: string,
): Promise<PostInsight[]> {
  const playlist = await fetchYoutubeJson(
    'playlistItems',
    {
      part: 'contentDetails',
      playlistId: uploadsPlaylistId,
      maxResults: String(RECENT_UPLOADS_LIMIT),
      key: apiKey,
    },
    playlistItemsSchema,
  )
  const videoIds = (playlist.items ?? [])
    .map((item) => item.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id))
  if (videoIds.length === 0) return []

  const videos = await fetchYoutubeJson(
    'videos',
    { part: 'snippet,statistics', id: videoIds.join(','), key: apiKey },
    videosSchema,
  )

  return (videos.items ?? []).map((video): PostInsight => {
    const views = toCount(video.statistics?.viewCount)
    const likes = toCount(video.statistics?.likeCount)
    const comments = toCount(video.statistics?.commentCount)
    return {
      id: video.id,
      title: video.snippet?.title ?? null,
      url: `https://www.youtube.com/watch?v=${video.id}`,
      thumbnailUrl: video.snippet?.thumbnails?.medium?.url ?? null,
      publishedAt: video.snippet?.publishedAt ?? null,
      views,
      likes,
      comments,
      /* The Data API v3 stopped reporting shares per video years ago — null is
         the honest answer, and YouTube ranks on views anyway. */
      shares: null,
      engagementRate: computeEngagementRate(views, likes, comments),
    }
  })
}

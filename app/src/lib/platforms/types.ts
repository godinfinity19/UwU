/**
 * Platform-connection contracts (Constitution §2/§A2). Everything the
 * Connections page renders flows through these types — UI and adapters both
 * depend on this file, never on each other.
 */

export type PlatformId = 'youtube' | 'facebook' | 'instagram' | 'threads' | 'tiktok' | 'snapchat'

export type ConnectionState = 'connected' | 'partial' | 'disconnected' | 'error'

/** One credential field a platform needs for a manual connect (from its docs). */
export type CredentialField = {
  /** Vault key this field is stored under (must exist in SECRET_KEYS). */
  vaultKey: string
  labelAr: string
  /** Short helper text: where to get this value (per the platform's docs). */
  hintAr: string
  placeholder?: string
  /** Secret values render as password inputs and are never echoed back. */
  secret: boolean
  required: boolean
}

/** Static metadata for one platform container (registry entry). */
export type PlatformMeta = {
  id: PlatformId
  labelAr: string
  /** Brand color (hex) for the icon tile / accents. */
  brandColor: string
  /** Official docs URL for the connect flow. */
  docsUrl: string
  descriptionAr: string
  fields: CredentialField[]
  /** Whether the insights adapter is implemented (UI shows تحليلات). */
  hasInsights: boolean
}

/** Live status of one platform connection (computed from the vault, no decrypt). */
export type PlatformStatus = {
  id: PlatformId
  state: ConnectionState
  /** Vault keys that are set (names only, never values). */
  setKeys: string[]
  /** Vault keys still missing for a full connection. */
  missingKeys: string[]
  /** Optional human note (e.g. "التوكن منتهي — أعد الربط"). */
  noteAr: string | null
}

// ── Insights ────────────────────────────────────────────────────────────────

export type PostInsight = {
  id: string
  title: string | null
  url: string | null
  thumbnailUrl: string | null
  publishedAt: string | null // ISO
  views: number | null
  likes: number | null
  comments: number | null
  /** likes+comments per 1000 views (null when views unknown). */
  engagementRate: number | null
}

export type BestTimeSlot = {
  /** 0 = Sunday … 6 = Saturday (Cairo time). */
  weekday: number
  /** 0-23 Cairo hour. */
  hour: number
  /** 0-100 relative score. */
  score: number
}

export type PlatformInsights = {
  platform: PlatformId
  fetchedAt: string
  /** Channel/page-level totals when the API provides them. */
  totals: { followers: number | null; views: number | null; posts: number | null }
  /** Most recent uploads/posts, newest first. */
  recentPosts: PostInsight[]
  /** Highest-engagement post of the last 7 days (null when no data). */
  bestOfWeek: PostInsight | null
  /** Highest-engagement post of the last 30 days. */
  bestOfMonth: PostInsight | null
  /** Top posting-time recommendations, best first (Cairo time). */
  bestTimes: BestTimeSlot[]
  /** Why bestTimes looks like this (data-driven vs default heuristic). */
  bestTimesBasisAr: string
}

/** Adapter port: fetch normalized insights for one platform (server-only). */
export type InsightsAdapter = (orgId: string) => Promise<PlatformInsights>

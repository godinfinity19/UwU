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
  /**
   * How to get the values above, from this platform's own console, in order.
   *
   * Written per platform rather than as one generic paragraph, because "open the
   * developer console and copy the key" is exactly the sentence that helps
   * nobody: every console is laid out differently and the thing you are looking
   * for is called something different in each. A field `hintAr` says WHAT a
   * value is; this says WHERE to walk to find it.
   *
   * Rendered inside a collapsed disclosure so it is available to whoever needs
   * it and invisible to whoever does not.
   */
  manualStepsAr: string[]
}

/**
 * Why a platform is not connected. A discriminator, not a sentence — the Arabic
 * note is derived FROM this, and the overview's alert copy is chosen from it too.
 * Comparing note strings to decide behaviour is how the two surfaces drift apart.
 */
export type DisconnectReason = 'expired' | 'no-token' | 'incomplete-fields' | null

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
  /** `null` exactly when `state === 'connected'`. */
  reason: DisconnectReason
  /**
   * The three facts below come from the token row's non-secret `meta`, so the
   * overview can render a connection without a second source. They were the
   * reason `platform_accounts` existed; nothing ever wrote that table, so the
   * whole dashboard reported every platform as disconnected while the vault knew
   * otherwise. Read the vault, and there is one answer instead of two.
   */
  connectedAt: string | null
  /** when the access token dies; `null` when nothing expires (e.g. a Page token) */
  expiresAt: string | null
  /** the account the exchange reported, when it reported one */
  accountName: string | null
  /**
   * ── the two capabilities, asked separately ────────────────────────────────
   *
   * "Connected" is not a property of a platform. It is a property of a platform
   * AND a thing you want to do with it, and for YouTube the two do not arrive
   * together: publishing comes from a sign-in, reading comes from a hand-entered
   * API key. Collapsing them into one flag is what produced a card that said
   * «متصل» over a panel that said «اربط يوتيوب أولًا» — both true, one word.
   *
   * `state` still answers "is there a working link at all" (it is `partial` when
   * one capability works and another does not). These two say WHICH.
   */
  canPublish: boolean
  canReadInsights: boolean
  /** Vault keys the insights adapter needs and does not have. */
  missingForInsights: string[]
  /**
   * Can «sign in with X» actually start?
   *
   * Computed on the SERVER, because the answer depends on the deployment's own
   * environment as well as the org's vault, and the browser can see neither.
   * The UI used to infer it from `setKeys` — i.e. "has this customer entered a
   * Client Secret" — which is why the automatic path opened a developer form
   * instead of a login screen. A customer does not have our App Secret and
   * never should.
   */
  appReady: boolean
}

// ── Insights ────────────────────────────────────────────────────────────────

export type PostInsight = {
  id: string
  title: string | null
  url: string | null
  thumbnailUrl: string | null
  publishedAt: string | null // ISO
  /**
   * ⚠️ `null` is a real answer and it is Facebook's permanent one.
   *
   * Meta removed `post_impressions` / `page_impressions` from the Pages Insights
   * API (they answer «(#100) The value must be a valid insights metric» on v25),
   * and `post_video_views` returns an empty series for Reels. Verified against
   * the live Graph API, not assumed. So any surface that ranks or charts by views
   * has to have an engagement path too, or Facebook renders as an empty panel on
   * a page with a quarter of a million followers.
   */
  views: number | null
  likes: number | null
  comments: number | null
  /** shares/reposts, where the platform reports them */
  shares: number | null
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

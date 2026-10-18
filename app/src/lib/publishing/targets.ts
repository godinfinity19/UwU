import type { Platform } from '@/types/db'

/**
 * One publishable platform's presentation (client-safe — no server imports, so
 * both client modals and server actions can read it). Open/closed (§4): adding a
 * platform is one entry here + its worker/n8n publish branch + token key.
 */
export type PublishPlatform = {
  id: Platform
  labelAr: string
  /** Brand color (hex) for the toggle/accent + icon tile. */
  brandColor: string
  /** True when the brand color is light (e.g. Snapchat yellow) and needs dark text/icon. */
  darkOnBrand?: boolean
}

/**
 * The single ordered registry of publishable platforms. Drives the publish-modal
 * toggles, the per-platform title/hashtag editors, and the published-platform
 * icon row on clip cards. One source of truth (§2) — never hardcode a platform
 * list in a component; iterate this.
 */
export const PUBLISH_PLATFORMS: readonly PublishPlatform[] = [
  { id: 'youtube', labelAr: 'YouTube', brandColor: '#FF0000' },
  { id: 'tiktok', labelAr: 'TikTok', brandColor: '#010101' },
  { id: 'facebook', labelAr: 'Facebook', brandColor: '#1877F2' },
  { id: 'instagram', labelAr: 'Instagram', brandColor: '#E4405F' },
  { id: 'snapchat', labelAr: 'Snapchat', brandColor: '#FFFC00', darkOnBrand: true },
]

/** Lookup one platform's presentation by id. */
export const PUBLISH_PLATFORM_BY_ID: Record<Platform, PublishPlatform> = Object.fromEntries(
  PUBLISH_PLATFORMS.map((p) => [p.id, p]),
) as Record<Platform, PublishPlatform>

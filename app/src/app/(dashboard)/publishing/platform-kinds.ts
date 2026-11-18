import type { MessageKey } from '@/lib/messages';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import { META_SCOPE_WORDS, TIKTOK_SCOPE_WORDS, YOUTUBE_SCOPE_WORDS } from '@/lib/publishing/scopes';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── Which sign-in each platform is connected through, and what its window says (ADR-108, ADR-118) ──
 *
 * Facebook and Instagram come through one Meta sign-in; YouTube through Google's; TikTok through its own. Each app
 * has its words for opening its dialog, for not being set up here, for what its sign-in may do, how it publishes and
 * where its keys are kept. Client-safe, so the Publishing page reads one table instead of asking which platform.
 */

export type ConnectApp = 'meta' | 'youtube' | 'tiktok';

/** Whether each app can be signed in through on this installation. */
export type Availability = Readonly<Record<ConnectApp, boolean>>;

const APP_OF: Partial<Record<SocialPlatformId, ConnectApp>> = { facebook: 'meta', instagram: 'meta', youtube: 'youtube', tiktok: 'tiktok' };

/** The app a platform is connected through, or null for one that is not built. */
export function connectAppOf(platform: SocialPlatformId): ConnectApp | null {
  return APP_OF[platform] ?? null;
}

/** Whether a platform is one an account can be connected on, so it can have publishing accounts. */
export function isPublishingPlatform(platform: SocialPlatformId): platform is PublishingPlatform {
  return connectAppOf(platform) !== null;
}

export const OPENING_WORDS = { meta: 'pub.meta.opening', youtube: 'pub.youtube.opening', tiktok: 'pub.tiktok.opening' } as const satisfies Record<ConnectApp, MessageKey>;

export const UNAVAILABLE_WORDS = { meta: 'pub.meta.unavailable', youtube: 'pub.youtube.unavailable', tiktok: 'pub.tiktok.unavailable' } as const satisfies Record<ConnectApp, MessageKey>;

export const SCOPE_LINES: Readonly<Record<ConnectApp, readonly MessageKey[]>> = {
  meta: META_SCOPE_WORDS,
  youtube: Object.values(YOUTUBE_SCOPE_WORDS),
  tiktok: Object.values(TIKTOK_SCOPE_WORDS),
};

export const RULE_LINES: Readonly<Record<ConnectApp, readonly MessageKey[]>> = {
  meta: ['pub.rules.once', 'pub.rules.page', 'pub.rules.instagram', 'pub.rules.caption'],
  youtube: ['pub.rules.once', 'pub.rules.youtube', 'pub.rules.youtubeTitle'],
  tiktok: ['pub.rules.once', 'pub.rules.tiktok', 'pub.rules.tiktokReview'],
};

export const SECURITY_LINES: Readonly<Record<ConnectApp, readonly MessageKey[]>> = {
  meta: ['pub.security.sealed', 'pub.security.passes', 'pub.security.remove'],
  youtube: ['pub.security.youtube.sealed', 'pub.security.passes', 'pub.security.youtube.remove'],
  tiktok: ['pub.security.tiktok.sealed', 'pub.security.passes', 'pub.security.tiktok.remove'],
};

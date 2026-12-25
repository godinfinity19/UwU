import type { MessageKey } from '@/lib/messages';
import type { PlatformStanding, SocialPlatformId } from '@/lib/publishing/platforms';
import {
  META_SCOPE_WORDS,
  PINTEREST_SCOPE_WORDS,
  SNAPCHAT_SCOPE_WORDS,
  TIKTOK_SCOPE_WORDS,
  VIMEO_SCOPE_WORDS,
  X_SCOPE_WORDS,
  YOUTUBE_SCOPE_WORDS,
} from '@/lib/publishing/scopes';
import type { SignInPlatform } from '@/lib/publishing/sign-in/types';
import type { Tone } from '@/components/ui/Pill';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── Which sign-in each platform is connected through, and what its window says (ADR-108, ADR-118…ADR-121, ADR-136) ──
 *
 * Facebook and Instagram come through one Meta sign-in; every other platform through its own (YouTube through
 * Google's). Each app has its words for opening its dialog, for not being set up here, for what its sign-in may do,
 * how it publishes and where its keys are kept, in tables typed over every app: a platform added to the database does
 * not compile until it has its words. Client-safe, so the Publishing page reads one table instead of asking which
 * platform.
 */

export type ConnectApp = 'meta' | SignInPlatform;

/** Whether each app can be signed in through on this installation. */
export type Availability = Readonly<Record<ConnectApp, boolean>>;

const APP_OF: Readonly<Record<PublishingPlatform, ConnectApp>> = {
  facebook: 'meta',
  instagram: 'meta',
  youtube: 'youtube',
  tiktok: 'tiktok',
  snapchat: 'snapchat',
  x: 'x',
  pinterest: 'pinterest',
  vimeo: 'vimeo',
};

/** Whether a platform is one an account can be connected on, so it can have publishing accounts. */
export function isPublishingPlatform(platform: SocialPlatformId): platform is PublishingPlatform {
  return Object.hasOwn(APP_OF, platform);
}

/** The app a platform is connected through, or null for one that is not built. */
export function connectAppOf(platform: SocialPlatformId): ConnectApp | null {
  return isPublishingPlatform(platform) ? APP_OF[platform] : null;
}

/** The app an account's platform is connected through. */
export const appOf = (platform: PublishingPlatform): ConnectApp => APP_OF[platform];

/** The company each app signs in through, named where the window says whose sign-in it is. */
export const SIGN_IN_COMPANY = {
  meta: 'Meta',
  youtube: 'Google',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  x: 'X',
  pinterest: 'Pinterest',
  vimeo: 'Vimeo',
} as const satisfies Record<ConnectApp, string>;

/** What one sign-in connects, as the manage window says it under its title. */
export const MANAGE_SUB = {
  meta: 'pub.manage.sub',
  youtube: 'pub.manage.sub.youtube',
  tiktok: 'pub.manage.sub.tiktok',
  snapchat: 'pub.manage.sub.snapchat',
  x: 'pub.manage.sub.x',
  pinterest: 'pub.manage.sub.pinterest',
  vimeo: 'pub.manage.sub.vimeo',
} as const satisfies Record<ConnectApp, MessageKey>;

export const OPENING_WORDS = {
  meta: 'pub.meta.opening',
  youtube: 'pub.youtube.opening',
  tiktok: 'pub.tiktok.opening',
  snapchat: 'pub.snapchat.opening',
  x: 'pub.x.opening',
  pinterest: 'pub.pinterest.opening',
  vimeo: 'pub.vimeo.opening',
} as const satisfies Record<ConnectApp, MessageKey>;

export const UNAVAILABLE_WORDS = {
  meta: 'pub.meta.unavailable',
  youtube: 'pub.youtube.unavailable',
  tiktok: 'pub.tiktok.unavailable',
  snapchat: 'pub.snapchat.unavailable',
  x: 'pub.x.unavailable',
  pinterest: 'pub.pinterest.unavailable',
  vimeo: 'pub.vimeo.unavailable',
} as const satisfies Record<ConnectApp, MessageKey>;

export const SCOPE_LINES: Readonly<Record<ConnectApp, readonly MessageKey[]>> = {
  meta: META_SCOPE_WORDS,
  youtube: Object.values(YOUTUBE_SCOPE_WORDS),
  tiktok: Object.values(TIKTOK_SCOPE_WORDS),
  snapchat: Object.values(SNAPCHAT_SCOPE_WORDS),
  x: Object.values(X_SCOPE_WORDS),
  pinterest: Object.values(PINTEREST_SCOPE_WORDS),
  vimeo: Object.values(VIMEO_SCOPE_WORDS),
};

export const RULE_LINES: Readonly<Record<ConnectApp, readonly MessageKey[]>> = {
  meta: ['pub.rules.once', 'pub.rules.page', 'pub.rules.instagram', 'pub.rules.caption'],
  youtube: ['pub.rules.once', 'pub.rules.youtube', 'pub.rules.youtubeTitle'],
  tiktok: ['pub.rules.once', 'pub.rules.tiktok', 'pub.rules.tiktokReview'],
  snapchat: ['pub.rules.once', 'pub.rules.snapchat', 'pub.rules.snapchatReview'],
  x: ['pub.rules.once', 'pub.rules.x', 'pub.rules.xWeight'],
  pinterest: ['pub.rules.once', 'pub.rules.pinterest', 'pub.rules.pinterestLater'],
  vimeo: ['pub.rules.once', 'pub.rules.vimeo', 'pub.rules.vimeoReady'],
};

export const SECURITY_LINES: Readonly<Record<ConnectApp, readonly MessageKey[]>> = {
  meta: ['pub.security.sealed', 'pub.security.passes', 'pub.security.remove'],
  youtube: ['pub.security.youtube.sealed', 'pub.security.passes', 'pub.security.youtube.remove'],
  tiktok: ['pub.security.tiktok.sealed', 'pub.security.passes', 'pub.security.tiktok.remove'],
  snapchat: ['pub.security.snapchat.sealed', 'pub.security.passes', 'pub.security.snapchat.remove'],
  x: ['pub.security.x.sealed', 'pub.security.passes', 'pub.security.x.remove'],
  pinterest: ['pub.security.pinterest.sealed', 'pub.security.passes', 'pub.security.pinterest.remove'],
  vimeo: ['pub.security.vimeo.sealed', 'pub.security.passes', 'pub.security.vimeo.idle', 'pub.security.vimeo.remove'],
};

/** How a platform or an account stands, as its pill says it. */
export const STANDING_TONE = { connected: 'ok', attention: 'bad', unlinked: 'bad', none: 'muted' } as const satisfies Record<PlatformStanding, Tone>;
export const STANDING_WORDS = { connected: 'pubstate.connected', attention: 'pubstate.needsSignIn', unlinked: 'pubstate.unlinked', none: 'pub.state.none' } as const satisfies Record<PlatformStanding, MessageKey>;

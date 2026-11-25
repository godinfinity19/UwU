import type { MessageKey } from '@/lib/messages';

/**
 * What each permission Meta's sign-in asks for lets the product do, as the Publishing page's manage window says
 * it (ADR-113): one line each, in the reader's language. Client-safe, so the page can import it; `scopes.test.ts`
 * holds it to `META_SCOPES` (`lib/meta/login.ts`, server-only), so a permission added there and not here fails.
 */
export const SCOPE_WORDS = {
  pages_show_list: 'pub.scope.pages_show_list',
  pages_read_engagement: 'pub.scope.pages_read_engagement',
  pages_manage_posts: 'pub.scope.pages_manage_posts',
  pages_manage_engagement: 'pub.scope.pages_manage_engagement',
  pages_read_user_content: 'pub.scope.pages_read_user_content',
  instagram_basic: 'pub.scope.instagram_basic',
  instagram_content_publish: 'pub.scope.instagram_content_publish',
  business_management: 'pub.scope.business_management',
} as const satisfies Record<string, MessageKey>;

export const META_SCOPE_WORDS: readonly MessageKey[] = Object.values(SCOPE_WORDS);

/** Google's two scopes for YouTube (ADR-118), held to `YOUTUBE_SCOPES` (`lib/youtube/google.ts`) by `scopes.test.ts`. */
export const YOUTUBE_SCOPE_WORDS = {
  'https://www.googleapis.com/auth/youtube.upload': 'pub.scope.youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly': 'pub.scope.youtube.readonly',
} as const satisfies Record<string, MessageKey>;

/** TikTok's three scopes (ADR-118, ADR-126), held to `TIKTOK_SCOPES` (`lib/tiktok/oauth.ts`) by `scopes.test.ts`. */
export const TIKTOK_SCOPE_WORDS = {
  'user.info.basic': 'pub.scope.tiktok.user',
  'video.publish': 'pub.scope.tiktok.publish',
  'video.upload': 'pub.scope.tiktok.upload',
} as const satisfies Record<string, MessageKey>;

/** Snap's one scope (ADR-119), held to `SNAPCHAT_SCOPES` (`lib/snapchat/oauth.ts`) by `scopes.test.ts`. */
export const SNAPCHAT_SCOPE_WORDS = {
  'snapchat-profile-api': 'pub.scope.snapchat.profile',
} as const satisfies Record<string, MessageKey>;

/** Pinterest's five scopes (ADR-121), held to `PINTEREST_SCOPES` (`lib/pinterest/oauth.ts`) by `scopes.test.ts`. */
export const PINTEREST_SCOPE_WORDS = {
  'boards:read': 'pub.scope.pinterest.boardsRead',
  'boards:write': 'pub.scope.pinterest.boardsWrite',
  'pins:read': 'pub.scope.pinterest.pinsRead',
  'pins:write': 'pub.scope.pinterest.pinsWrite',
  'user_accounts:read': 'pub.scope.pinterest.account',
} as const satisfies Record<string, MessageKey>;

/** X's five scopes (ADR-120), held to `X_SCOPES` (`lib/x/oauth.ts`) by `scopes.test.ts`. */
export const X_SCOPE_WORDS = {
  'tweet.read': 'pub.scope.x.read',
  'tweet.write': 'pub.scope.x.write',
  'users.read': 'pub.scope.x.users',
  'media.write': 'pub.scope.x.media',
  'offline.access': 'pub.scope.x.offline',
} as const satisfies Record<string, MessageKey>;

/** Vimeo's four scopes (ADR-136), held to `VIMEO_SCOPES` (`lib/vimeo/oauth.ts`) by `scopes.test.ts`. */
export const VIMEO_SCOPE_WORDS = {
  public: 'pub.scope.vimeo.public',
  private: 'pub.scope.vimeo.private',
  upload: 'pub.scope.vimeo.upload',
  edit: 'pub.scope.vimeo.edit',
} as const satisfies Record<string, MessageKey>;

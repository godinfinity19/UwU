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

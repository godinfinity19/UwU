import 'server-only';

import { tiktokSettings, youtubeSettings } from '@/lib/env';
import { renewTikTokToken } from '@/lib/tiktok/oauth';
import { renewGoogleToken } from '@/lib/youtube/google';
import type { PublishingPlatform } from '@/types/db';

import type { PlatformResult } from './platform-error';
import type { TokenRenewal } from './tokens';

/**
 * ── How each platform's token is kept usable (ADR-118) ───────────────────────
 *
 * Meta's Page token lasts; Google's and TikTok's access tokens are renewed from a refresh token, through the app's
 * own client, which may not be set up on this installation. `accounts.ts` asks here before it opens a token.
 */

export type Renewal =
  /** a token that does not end on its own: Meta's Page token */
  | { readonly kind: 'lasting' }
  /** the platform's app is not set up here, so nothing can be renewed */
  | { readonly kind: 'not-set-up'; readonly missing: readonly string[] }
  | { readonly kind: 'renewable'; readonly renew: (refreshToken: string, nowMs: number) => Promise<PlatformResult<TokenRenewal>> };

const RENEWALS: Partial<Record<PublishingPlatform, () => Renewal>> = {
  youtube: () => {
    const app = youtubeSettings();
    return app.ok ? { kind: 'renewable', renew: (token, nowMs) => renewGoogleToken(app, token, nowMs) } : { kind: 'not-set-up', missing: app.missing };
  },
  tiktok: () => {
    const app = tiktokSettings();
    return app.ok
      ? { kind: 'renewable', renew: (token, nowMs) => renewTikTokToken({ clientKey: app.clientId, clientSecret: app.clientSecret }, token, nowMs) }
      : { kind: 'not-set-up', missing: app.missing };
  },
};

/** How a platform's token is kept usable: it lasts, or it is renewed, or its app is not set up. */
export function renewalFor(platform: PublishingPlatform): Renewal {
  return RENEWALS[platform]?.() ?? { kind: 'lasting' };
}

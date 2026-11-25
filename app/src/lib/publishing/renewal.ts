import 'server-only';

import { pinterestSettings, snapchatSettings, tiktokSettings, xSettings, youtubeSettings, type OAuthAppSettings } from '@/lib/env';
import { renewPinterestToken } from '@/lib/pinterest/oauth';
import { renewSnapToken } from '@/lib/snapchat/oauth';
import { renewTikTokToken } from '@/lib/tiktok/oauth';
import { renewXToken } from '@/lib/x/oauth';
import { renewGoogleToken } from '@/lib/youtube/google';
import type { PublishingPlatform } from '@/types/db';

import type { PlatformResult } from './platform-error';
import type { AppKeys, SignInPlatform } from './sign-in/types';
import type { TokenRenewal } from './tokens';

/**
 * ── How each platform's token is kept usable (ADR-118, ADR-136) ──────────────
 *
 * Meta's Page token lasts, and so does Vimeo's (it has no end and no refresh token, and works while it is used); every
 * other platform signed in to through its own OAuth renews a short access token from a refresh token, through the
 * app's own client, which may not be set up on this installation. `accounts.ts` asks here before it opens a token.
 * Typed over every such platform: one added to the database does not compile until it says which it is.
 */

export type Renewal =
  /** a token that does not end on its own: Meta's Page token, Vimeo's */
  | { readonly kind: 'lasting' }
  /** the platform's app is not set up here, so nothing can be renewed */
  | { readonly kind: 'not-set-up'; readonly missing: readonly string[] }
  | { readonly kind: 'renewable'; readonly renew: (refreshToken: string, nowMs: number) => Promise<PlatformResult<TokenRenewal>> };

type Renewer = { readonly settings: () => OAuthAppSettings; readonly renew: (app: AppKeys, refreshToken: string, nowMs: number) => Promise<PlatformResult<TokenRenewal>> };

/** Each platform's renewal, or `lasting` for one whose token needs none. */
const RENEWERS: Readonly<Record<SignInPlatform, Renewer | 'lasting'>> = {
  youtube: { settings: youtubeSettings, renew: (app, token, nowMs) => renewGoogleToken(app, token, nowMs) },
  tiktok: { settings: tiktokSettings, renew: (app, token, nowMs) => renewTikTokToken({ clientKey: app.clientId, clientSecret: app.clientSecret }, token, nowMs) },
  snapchat: { settings: snapchatSettings, renew: (app, token, nowMs) => renewSnapToken(app, token, nowMs) },
  x: { settings: xSettings, renew: (app, token, nowMs) => renewXToken(app, token, nowMs) },
  pinterest: { settings: pinterestSettings, renew: (app, token, nowMs) => renewPinterestToken(app, token, nowMs) },
  vimeo: 'lasting',
};

const isSignedInThroughItsOwn = (platform: PublishingPlatform): platform is SignInPlatform => Object.hasOwn(RENEWERS, platform);

/** How a platform's token is kept usable: it lasts, or it is renewed, or its app is not set up. */
export function renewalFor(platform: PublishingPlatform): Renewal {
  if (!isSignedInThroughItsOwn(platform)) return { kind: 'lasting' };
  const renewer = RENEWERS[platform];
  if (renewer === 'lasting') return { kind: 'lasting' };
  const app = renewer.settings();
  return app.ok ? { kind: 'renewable', renew: (token, nowMs) => renewer.renew(app, token, nowMs) } : { kind: 'not-set-up', missing: app.missing };
}

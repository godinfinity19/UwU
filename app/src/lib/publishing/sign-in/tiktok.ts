import 'server-only';

import { tiktokSettings } from '@/lib/env';
import { exchangeTikTokCode, readTikTokUser, revokeTikTokToken, tiktokAuthorizeUrl } from '@/lib/tiktok/oauth';
import { readTikTokCreator } from '@/lib/tiktok/posting';

import { failedAt, keptAs, revokedOrLogged } from './shared';
import type { AppKeys, SignInProvider } from './types';

/**
 * TikTok's sign-in, to connect a TikTok account (ADR-118). A web app sends no PKCE: TikTok's token page asks a
 * `code_verifier` of mobile and desktop apps only. A sign-in without `video.publish` is refused and its grant revoked;
 * TikTok revokes through the access token. The username is read for a post's link; the account is kept without it
 * when TikTok does not answer.
 */

const keys = (app: AppKeys) => ({ clientKey: app.clientId, clientSecret: app.clientSecret });

const revoke: NonNullable<SignInProvider['revoke']> = (app, tokens) => revokedOrLogged('tiktok', revokeTikTokToken(keys(app), tokens.access));

export const tiktokSignIn: SignInProvider = {
  settings: tiktokSettings,
  pkce: false,
  authorizeUrl: ({ app, redirectUri, state }) => tiktokAuthorizeUrl({ clientKey: app.clientId, redirectUri, state }),
  revoke,
  finish: async ({ app, code, redirectUri, who, nowMs }) => {
    const signIn = await exchangeTikTokCode({ app: keys(app), redirectUri, code, nowMs });
    if (!signIn.ok) return failedAt('tiktok', 'exchanging the code', signIn.error);
    const grant = signIn.value;
    if (!grant.scopes.includes('video.publish')) {
      await revoke(app, { access: grant.accessToken, refresh: grant.refreshToken });
      return 'scope';
    }
    const user = await readTikTokUser(grant.accessToken);
    if (!user.ok) return failedAt('tiktok', 'reading the account', user.error);
    const creator = await readTikTokCreator(grant.accessToken);
    return keptAs(who, {
      platform: 'tiktok',
      externalId: grant.openId,
      name: user.value.name,
      handle: creator.ok ? creator.value.username : null,
      tokens: grant,
    });
  },
};

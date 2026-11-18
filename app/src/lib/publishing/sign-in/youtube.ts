import 'server-only';

import { youtubeSettings } from '@/lib/env';
import { exchangeGoogleCode, googleAuthorizeUrl, revokeGoogleToken, YOUTUBE_UPLOAD_SCOPE } from '@/lib/youtube/google';
import { readOwnChannel } from '@/lib/youtube/videos';

import { failedAt, keptAs, revokedOrLogged } from './shared';
import type { SignInProvider } from './types';

/**
 * Google's sign-in, to connect a YouTube channel (ADR-118): PKCE, offline access and the consent screen every time.
 * A sign-in without the upload scope (a person can untick it on Google's screen), or a Google account with no
 * channel, is refused and its grant revoked. Google revokes a whole grant through its refresh token.
 */

const revoke: NonNullable<SignInProvider['revoke']> = (_app, tokens) => revokedOrLogged('youtube', revokeGoogleToken(tokens.refresh ?? tokens.access));

export const youtubeSignIn: SignInProvider = {
  settings: youtubeSettings,
  pkce: true,
  authorizeUrl: ({ app, redirectUri, state, challenge }) => {
    // a programming error, not a person's: `openSignIn` makes the challenge for every provider that asks for one
    if (!challenge) throw new Error('Google’s sign-in opens only with a PKCE challenge');
    return googleAuthorizeUrl({ clientId: app.clientId, redirectUri, state, challenge });
  },
  revoke,
  finish: async ({ app, code, verifier, redirectUri, who, nowMs }) => {
    if (!verifier) return 'failed';
    const signIn = await exchangeGoogleCode({ app, redirectUri, code, verifier, nowMs });
    if (!signIn.ok) return failedAt('youtube', 'exchanging the code', signIn.error);
    const grant = signIn.value;
    const held = { access: grant.accessToken, refresh: grant.refreshToken };
    if (!grant.scopes.includes(YOUTUBE_UPLOAD_SCOPE)) {
      await revoke(app, held);
      return 'scope';
    }
    const channel = await readOwnChannel(grant.accessToken);
    if (!channel.ok) return failedAt('youtube', 'reading the channel', channel.error);
    if (!channel.value) {
      await revoke(app, held);
      return 'nochannel';
    }
    return keptAs(who, { platform: 'youtube', externalId: channel.value.id, name: channel.value.title, handle: channel.value.handle, tokens: grant });
  },
};

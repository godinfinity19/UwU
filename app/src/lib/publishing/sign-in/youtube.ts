import 'server-only';

import { youtubeSettings } from '@/lib/env';
import { exchangeGoogleCode, googleAuthorizeUrl, revokeGoogleToken, YOUTUBE_SCOPES } from '@/lib/youtube/google';
import { readOwnChannel } from '@/lib/youtube/videos';

import { failedAt, keptAs, revokedOrLogged } from './shared';
import type { SignInProvider } from './types';

/**
 * Google's sign-in, to connect a YouTube channel (ADR-118): PKCE, offline access and the consent screen every time.
 * Both scopes are needed, each for what the Publishing page says it does: `youtube.upload` publishes a clip and
 * `youtube.readonly` names the channel, lists its uploads for full automation and follows a clip's processing. A
 * sign-in without either (a person can untick one on Google's screen), or a Google account with no channel, is refused
 * and its grant revoked. Google revokes a whole grant through its refresh token. The channel is kept with its picture,
 * read in the same answer as its name.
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
    if (!YOUTUBE_SCOPES.every((scope) => grant.scopes.includes(scope))) {
      await revoke(app, held);
      return 'scope';
    }
    const channel = await readOwnChannel(grant.accessToken);
    if (!channel.ok) return failedAt('youtube', 'reading the channel', channel.error);
    if (!channel.value) {
      await revoke(app, held);
      return 'nochannel';
    }
    const { id, title, handle, picture } = channel.value;
    return keptAs(who, { platform: 'youtube', externalId: id, name: title, handle, picture, tokens: grant });
  },
};

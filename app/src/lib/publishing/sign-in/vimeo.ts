import 'server-only';

import { vimeoSettings } from '@/lib/env';
import { exchangeVimeoCode, revokeVimeoToken, VIMEO_SCOPES, vimeoAuthorizeUrl } from '@/lib/vimeo/oauth';

import { failedAt, keptAs, revokedOrLogged } from './shared';
import type { SignInProvider } from './types';

/**
 * Vimeo's sign-in, to connect a Vimeo account (ADR-136): the authorization code grant, with no PKCE named. Vimeo lets
 * the person untick a scope on its screen, so a grant without every scope an upload needs is revoked and not kept. The
 * account is kept by its user id, with its token alone: it has no end and no refresh token, and `DELETE /tokens`
 * withdraws it when the account is disconnected.
 */

const revoke: NonNullable<SignInProvider['revoke']> = (_app, tokens) => revokedOrLogged('vimeo', revokeVimeoToken(tokens.access));

export const vimeoSignIn: SignInProvider = {
  settings: vimeoSettings,
  pkce: false,
  authorizeUrl: ({ app, redirectUri, state }) => vimeoAuthorizeUrl({ clientId: app.clientId, redirectUri, state }),
  revoke,
  finish: async ({ app, code, redirectUri, who }) => {
    const signIn = await exchangeVimeoCode({ app, redirectUri, code });
    if (!signIn.ok) return failedAt('vimeo', 'exchanging the code', signIn.error);
    const { token, scopes, user } = signIn.value;
    if (!VIMEO_SCOPES.every((scope) => scopes.includes(scope))) {
      await revoke(app, { access: token, refresh: null });
      return 'scope';
    }
    return keptAs(who, {
      platform: 'vimeo',
      externalId: user.id,
      name: user.name,
      handle: null,
      tokens: { accessToken: token, accessExpiresAt: null, refreshToken: null, refreshExpiresAt: null },
    });
  },
};

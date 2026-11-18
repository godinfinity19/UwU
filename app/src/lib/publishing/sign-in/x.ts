import 'server-only';

import { xSettings } from '@/lib/env';
import { exchangeXCode, readXUser, revokeXToken, X_SCOPES, xAuthorizeUrl } from '@/lib/x/oauth';

import { failedAt, keptAs, revokedOrLogged } from './shared';
import type { SignInProvider } from './types';

/**
 * X's sign-in, to connect an X account (ADR-120): OAuth 2.0 with PKCE and a confidential client. A sign-in whose
 * answer names its scopes without every one posting needs is refused and its grant revoked; the account is kept by
 * its id, with its handle for a post's link. X revokes a grant through its refresh token.
 */

const revoke: NonNullable<SignInProvider['revoke']> = (app, tokens) => revokedOrLogged('x', revokeXToken(app, tokens.refresh ?? tokens.access));

export const xSignIn: SignInProvider = {
  settings: xSettings,
  pkce: true,
  authorizeUrl: ({ app, redirectUri, state, challenge }) => {
    // a programming error, not a person's: `openSignIn` makes the challenge for every provider that asks for one
    if (!challenge) throw new Error('X’s sign-in opens only with a PKCE challenge');
    return xAuthorizeUrl({ clientId: app.clientId, redirectUri, state, challenge });
  },
  revoke,
  finish: async ({ app, code, verifier, redirectUri, who, nowMs }) => {
    if (!verifier) return 'failed';
    const signIn = await exchangeXCode({ app, redirectUri, code, verifier, nowMs });
    if (!signIn.ok) return failedAt('x', 'exchanging the code', signIn.error);
    const grant = signIn.value;
    if (grant.scopes && !X_SCOPES.every((scope) => grant.scopes?.includes(scope))) {
      await revoke(app, { access: grant.accessToken, refresh: grant.refreshToken });
      return 'scope';
    }
    const user = await readXUser(grant.accessToken);
    if (!user.ok) return failedAt('x', 'reading the account', user.error);
    return keptAs(who, { platform: 'x', externalId: user.value.id, name: user.value.name, handle: user.value.username, tokens: grant });
  },
};

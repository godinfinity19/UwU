import 'server-only';

import { pinterestSettings } from '@/lib/env';
import { exchangePinterestCode, PINTEREST_SCOPES, pinterestAuthorizeUrl, readPinterestUser } from '@/lib/pinterest/oauth';

import { failedAt, keptAs } from './shared';
import type { SignInProvider } from './types';

/**
 * Pinterest's sign-in, to connect a Pinterest account (ADR-121). Pinterest names no PKCE and no revoke. A sign-in
 * whose answer names its scopes without every one a Pin needs is refused; a person's account Pinterest will not hand
 * over (an app it has not authorised for personal accounts, ISSUES `INF-26`) is read as "no account to post to".
 */

export const pinterestSignIn: SignInProvider = {
  settings: pinterestSettings,
  pkce: false,
  authorizeUrl: ({ app, redirectUri, state }) => pinterestAuthorizeUrl({ clientId: app.clientId, redirectUri, state }),
  revoke: null,
  finish: async ({ app, code, redirectUri, who, nowMs }) => {
    const signIn = await exchangePinterestCode({ app, redirectUri, code, nowMs });
    if (!signIn.ok) return failedAt('pinterest', 'exchanging the code', signIn.error);
    const grant = signIn.value;
    if (grant.scopes && !PINTEREST_SCOPES.every((scope) => grant.scopes?.includes(scope))) return 'scope';
    const user = await readPinterestUser(grant.accessToken);
    if (!user.ok) {
      failedAt('pinterest', 'reading the account', user.error);
      return user.error.kind === 'permission' ? 'nochannel' : 'failed';
    }
    return keptAs(who, { platform: 'pinterest', externalId: user.value.id, name: user.value.name, handle: user.value.username, tokens: grant });
  },
};

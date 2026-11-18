import 'server-only';

import { snapchatSettings } from '@/lib/env';
import { exchangeSnapCode, readSnapProfile, SNAPCHAT_SCOPES, snapAuthorizeUrl } from '@/lib/snapchat/oauth';

import { failedAt, keptAs } from './shared';
import type { SignInProvider } from './types';

/**
 * Snap's sign-in, to connect a Snapchat public profile (ADR-119). Snap names no PKCE and no revoke. A sign-in whose
 * answer names its scopes without `snapchat-profile-api` is refused; one whose answer names none is judged by the
 * profile read, which needs that scope. A profile Snap will not hand over (no public profile, or an app it has not
 * allowlisted, ISSUES `INF-24`) is read as "no profile to post to".
 */

export const snapchatSignIn: SignInProvider = {
  settings: snapchatSettings,
  pkce: false,
  authorizeUrl: ({ app, redirectUri, state }) => snapAuthorizeUrl({ clientId: app.clientId, redirectUri, state }),
  revoke: null,
  finish: async ({ app, code, redirectUri, who, nowMs }) => {
    const signIn = await exchangeSnapCode({ app, redirectUri, code, nowMs });
    if (!signIn.ok) return failedAt('snapchat', 'exchanging the code', signIn.error);
    const grant = signIn.value;
    if (grant.scopes && !SNAPCHAT_SCOPES.every((scope) => grant.scopes?.includes(scope))) return 'scope';
    const profile = await readSnapProfile(grant.accessToken);
    if (!profile.ok) {
      failedAt('snapchat', 'reading the public profile', profile.error);
      return profile.error.kind === 'permission' ? 'nochannel' : 'failed';
    }
    return keptAs(who, { platform: 'snapchat', externalId: profile.value.id, name: profile.value.name, handle: profile.value.username, tokens: grant });
  },
};

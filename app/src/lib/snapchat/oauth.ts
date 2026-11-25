import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { after, type RenewableTokens, type TokenRenewal } from '@/lib/publishing/tokens';
import { oneLine } from '@/lib/text';

import { bearer, SNAP_API, SNAP_PROFILE_ID, snapCall, snapErrorOf } from './api';

/**
 * ── A person's Snapchat sign-in, for their public profile (ADR-119) ──────────
 *
 * The Public Profile API's getting-started page (developers.snap.com, read 2026-11-18): the dialog at
 * `accounts.snapchat.com/login/oauth2/authorize` with `scope=snapchat-profile-api` and a state; the code exchanged at
 * `…/login/oauth2/access_token` with the client's secret (no PKCE is named); an access token that lives an hour,
 * renewed from the refresh token, whose answer may carry a new one. The API is allowlisted: an app Snap has not
 * allowlisted signs in and is refused at its first call (ISSUES `INF-24`). Snap names no revoke endpoint.
 */

export const SNAP_AUTHORIZE_URL = 'https://accounts.snapchat.com/login/oauth2/authorize';
const SNAP_TOKEN_URL = 'https://accounts.snapchat.com/login/oauth2/access_token';

export const SNAPCHAT_SCOPES = ['snapchat-profile-api'] as const;

export type SnapApp = { readonly clientId: string; readonly clientSecret: string };

/** Snap's dialog for this person, with the state the callback checks. */
export function snapAuthorizeUrl(input: { readonly clientId: string; readonly redirectUri: string; readonly state: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: SNAPCHAT_SCOPES.join(' '),
    state: input.state,
  });
  return `${SNAP_AUTHORIZE_URL}?${params.toString()}`;
}

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(8192),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).max(8192).optional(),
  scope: z.string().max(2000).optional(),
});

export type SnapSignIn = RenewableTokens & { readonly scopes: readonly string[] | null };

/** The code from Snap's dialog, exchanged for this person's tokens; a sign-in without a refresh token is refused. */
export async function exchangeSnapCode(input: { readonly app: SnapApp; readonly redirectUri: string; readonly code: string; readonly nowMs: number }): Promise<PlatformResult<SnapSignIn>> {
  const answer = await platformCall(
    {
      url: SNAP_TOKEN_URL,
      method: 'POST',
      form: { grant_type: 'authorization_code', code: input.code, redirect_uri: input.redirectUri, client_id: input.app.clientId, client_secret: input.app.clientSecret },
    },
    tokenAnswer,
    snapErrorOf,
  );
  if (!answer.ok) return answer;
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken, scope } = answer.value;
  if (!refreshToken) return platformFail({ kind: 'malformed', detail: 'Snap issued no refresh token.' });
  return platformOk({
    accessToken,
    accessExpiresAt: after(input.nowMs, expiresIn),
    refreshToken,
    refreshExpiresAt: null,
    // Snap's answer may omit the scope; the profile read then says whether the sign-in can post
    scopes: scope ? scope.split(/[\s,]+/).filter(Boolean) : null,
  });
}

/** A new access token from the refresh token, and the new refresh token when Snap hands one back. */
export async function renewSnapToken(app: SnapApp, refreshToken: string, nowMs: number): Promise<PlatformResult<TokenRenewal>> {
  const answer = await platformCall(
    {
      url: SNAP_TOKEN_URL,
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: app.clientId, client_secret: app.clientSecret },
    },
    tokenAnswer,
    snapErrorOf,
  );
  if (!answer.ok) return answer;
  return platformOk({
    accessToken: answer.value.access_token,
    accessExpiresAt: after(nowMs, answer.value.expires_in),
    refreshToken: answer.value.refresh_token ?? null,
    refreshExpiresAt: null,
  });
}

const profileFields = z.object({
  // the id goes into every address the profile is posted through: one Snap would not hand out is never kept
  id: z.string().regex(SNAP_PROFILE_ID),
  display_name: z.string().max(300).optional(),
  snap_user_name: z.string().max(100).optional(),
});

const myProfileAnswer = z.union([
  z.object({ public_profiles: z.array(z.object({ public_profile: profileFields })).min(1).max(5) }),
  z.object({ public_profile: profileFields }),
]);

export type SnapProfile = { readonly id: string; readonly name: string; readonly username: string | null };

/** The public profile of the person who signed in (`my_profile`). */
export async function readSnapProfile(token: string): Promise<PlatformResult<SnapProfile>> {
  const answer = await snapCall({ url: `${SNAP_API}/v1/public_profiles/my_profile`, method: 'GET', headers: bearer(token) }, myProfileAnswer);
  if (!answer.ok) return answer;
  const profile = 'public_profile' in answer.value ? answer.value.public_profile : answer.value.public_profiles[0]?.public_profile;
  if (!profile) return platformFail({ kind: 'malformed', detail: 'Snap gave no public profile.' });
  const username = profile.snap_user_name ? oneLine(profile.snap_user_name) : null;
  return platformOk({ id: profile.id, name: oneLine(profile.display_name ?? username ?? '') || 'Snapchat', username });
}

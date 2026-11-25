import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { after, type RenewableTokens, type TokenRenewal } from '@/lib/publishing/tokens';
import { oneLine } from '@/lib/text';

import { bearer, X_API, X_ID, xCall, xErrorOf } from './api';

/**
 * ── A person's X sign-in (ADR-120) ───────────────────────────────────────────
 *
 * OAuth 2.0's authorization code with PKCE (docs.x.com, read 2026-11-18): the dialog at `x.com/i/oauth2/authorize`
 * with a state and an S256 challenge; the code exchanged at `api.x.com/2/oauth2/token` with the verifier, a
 * confidential client authenticating with a Basic header; an access token of two hours, and a refresh token only for
 * `offline.access`. X's pages do not say whether a renewal replaces the refresh token, so one handed back is kept and
 * none keeps the old. Disconnecting revokes the refresh token at `/2/oauth2/revoke`. Scopes: `users.read` and
 * `tweet.read` to name the account, `tweet.write` to post, `media.write` to upload the clip, `offline.access` to stay
 * connected.
 */

export const X_AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize';
const TOKEN_URL = `${X_API}/2/oauth2/token`;
const REVOKE_URL = `${X_API}/2/oauth2/revoke`;

export const X_SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'] as const;

export type XApp = { readonly clientId: string; readonly clientSecret: string };

/** A confidential client's Basic header, as X's token and revoke endpoints take it. */
const basic = (app: XApp): Record<string, string> => ({ authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` });

/** X's dialog for this person, with the state the callback checks and the PKCE challenge. */
export function xAuthorizeUrl(input: { readonly clientId: string; readonly redirectUri: string; readonly state: string; readonly challenge: string }): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: X_SCOPES.join(' '),
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
  });
  return `${X_AUTHORIZE_URL}?${params.toString()}`;
}

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(8192),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).max(8192).optional(),
  scope: z.string().max(2000).optional(),
});

export type XSignIn = RenewableTokens & { readonly scopes: readonly string[] | null };

/** The code from X's dialog, exchanged with the verifier for this person's tokens; a sign-in without a refresh token is refused. */
export async function exchangeXCode(input: {
  readonly app: XApp;
  readonly redirectUri: string;
  readonly code: string;
  readonly verifier: string;
  readonly nowMs: number;
}): Promise<PlatformResult<XSignIn>> {
  const answer = await platformCall(
    {
      url: TOKEN_URL,
      method: 'POST',
      headers: basic(input.app),
      form: { code: input.code, grant_type: 'authorization_code', redirect_uri: input.redirectUri, code_verifier: input.verifier },
    },
    tokenAnswer,
    xErrorOf,
  );
  if (!answer.ok) return answer;
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken, scope } = answer.value;
  if (!refreshToken) return platformFail({ kind: 'malformed', detail: 'X issued no refresh token.' });
  return platformOk({
    accessToken,
    accessExpiresAt: after(input.nowMs, expiresIn),
    refreshToken,
    refreshExpiresAt: null,
    scopes: scope ? scope.split(/\s+/).filter(Boolean) : null,
  });
}

/** A new access token from the refresh token, and the new refresh token when X hands one back. */
export async function renewXToken(app: XApp, refreshToken: string, nowMs: number): Promise<PlatformResult<TokenRenewal>> {
  const answer = await platformCall(
    { url: TOKEN_URL, method: 'POST', headers: basic(app), form: { grant_type: 'refresh_token', refresh_token: refreshToken } },
    tokenAnswer,
    xErrorOf,
  );
  if (!answer.ok) return answer;
  return platformOk({
    accessToken: answer.value.access_token,
    accessExpiresAt: after(nowMs, answer.value.expires_in),
    refreshToken: answer.value.refresh_token ?? null,
    refreshExpiresAt: null,
  });
}

/** The refresh token revoked at X, when the account is disconnected. */
export async function revokeXToken(app: XApp, token: string): Promise<PlatformResult<void>> {
  const answer = await platformCall({ url: REVOKE_URL, method: 'POST', headers: basic(app), form: { token } }, z.unknown(), xErrorOf);
  return answer.ok ? platformOk(undefined) : answer;
}

const meAnswer = z.object({
  data: z.object({ id: z.string().regex(X_ID), name: z.string().max(300).optional(), username: z.string().regex(/^[A-Za-z0-9_]{1,15}$/) }),
});

export type XUser = { readonly id: string; readonly name: string; readonly username: string };

/** The account the person signed in with: its id, its name and its handle, the handle a post's link is built from. */
export async function readXUser(token: string): Promise<PlatformResult<XUser>> {
  const answer = await xCall({ url: `${X_API}/2/users/me`, method: 'GET', headers: bearer(token) }, meAnswer);
  if (!answer.ok) return answer;
  const { id, name, username } = answer.value.data;
  return platformOk({ id, name: oneLine(name ?? '') || username, username });
}

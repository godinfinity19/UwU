import 'server-only';

import { z } from 'zod';

import { platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { after, type RenewableTokens, type TokenRenewal } from '@/lib/publishing/tokens';
import { oneLine } from '@/lib/text';

import { bearer, PINTEREST_API, PINTEREST_ID, pinterestCall, pinterestErrorOf } from './api';

/**
 * ── A person's Pinterest sign-in (ADR-121) ───────────────────────────────────
 *
 * Pinterest's authentication page (developers.pinterest.com, read 2026-11-18): the dialog at `www.pinterest.com/oauth/`
 * with the scopes and a state; the code exchanged at `api.pinterest.com/v5/oauth/token` with the app's Basic header;
 * an access token of 30 days and a continuous refresh token of 60 days, renewed (and replaced) at every renewal and
 * refreshable indefinitely while it is used within 60 days; no revoke endpoint. `continuous_refresh` asks an app made
 * before 2025-09-25 for the same refresh token every newer app gets. Scopes: the ones Pinterest names for creating a
 * Pin (`boards:read`, `boards:write`, `pins:read`, `pins:write`), and `user_accounts:read` to name the account.
 */

export const PINTEREST_AUTHORIZE_URL = 'https://www.pinterest.com/oauth/';
const TOKEN_URL = `${PINTEREST_API}/v5/oauth/token`;

export const PINTEREST_SCOPES = ['boards:read', 'boards:write', 'pins:read', 'pins:write', 'user_accounts:read'] as const;

export type PinterestApp = { readonly clientId: string; readonly clientSecret: string };

const basic = (app: PinterestApp): Record<string, string> => ({ authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` });

/** Pinterest's dialog for this person, with the state the callback checks. */
export function pinterestAuthorizeUrl(input: { readonly clientId: string; readonly redirectUri: string; readonly state: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: PINTEREST_SCOPES.join(','),
    state: input.state,
  });
  return `${PINTEREST_AUTHORIZE_URL}?${params.toString()}`;
}

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(8192),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).max(8192),
  refresh_token_expires_in: z.number().int().positive().optional(),
  scope: z.string().max(2000).optional(),
});

type TokenAnswer = z.infer<typeof tokenAnswer>;

export type PinterestSignIn = RenewableTokens & { readonly scopes: readonly string[] | null };

const tokensOf = (answer: TokenAnswer, nowMs: number): PinterestSignIn => ({
  accessToken: answer.access_token,
  accessExpiresAt: after(nowMs, answer.expires_in),
  refreshToken: answer.refresh_token,
  refreshExpiresAt: answer.refresh_token_expires_in ? after(nowMs, answer.refresh_token_expires_in) : null,
  scopes: answer.scope ? answer.scope.split(/[\s,]+/).filter(Boolean) : null,
});

/** The code from Pinterest's dialog, exchanged for this person's tokens. */
export async function exchangePinterestCode(input: {
  readonly app: PinterestApp;
  readonly redirectUri: string;
  readonly code: string;
  readonly nowMs: number;
}): Promise<PlatformResult<PinterestSignIn>> {
  const answer = await platformCall(
    {
      url: TOKEN_URL,
      method: 'POST',
      headers: basic(input.app),
      form: { grant_type: 'authorization_code', code: input.code, redirect_uri: input.redirectUri, continuous_refresh: 'true' },
    },
    tokenAnswer,
    pinterestErrorOf,
  );
  return answer.ok ? platformOk(tokensOf(answer.value, input.nowMs)) : answer;
}

/** A new access token and the new continuous refresh token from the refresh token; the one sent is replaced. */
export async function renewPinterestToken(app: PinterestApp, refreshToken: string, nowMs: number): Promise<PlatformResult<TokenRenewal>> {
  const answer = await platformCall(
    { url: TOKEN_URL, method: 'POST', headers: basic(app), form: { grant_type: 'refresh_token', refresh_token: refreshToken } },
    tokenAnswer,
    pinterestErrorOf,
  );
  if (!answer.ok) return answer;
  const { accessToken, accessExpiresAt, refreshToken: next, refreshExpiresAt } = tokensOf(answer.value, nowMs);
  return platformOk({ accessToken, accessExpiresAt, refreshToken: next, refreshExpiresAt });
}

const accountAnswer = z.object({
  id: z.string().regex(PINTEREST_ID).optional(),
  username: z.string().regex(/^[A-Za-z0-9_]{1,30}$/),
  business_name: z.string().max(300).nullable().optional(),
  account_type: z.string().max(40).optional(),
});

export type PinterestUser = { readonly id: string; readonly name: string; readonly username: string };

/** The account the person signed in with: by its id where Pinterest gives one, else its username, which is unique too. */
export async function readPinterestUser(token: string): Promise<PlatformResult<PinterestUser>> {
  const answer = await pinterestCall({ url: `${PINTEREST_API}/v5/user_account`, method: 'GET', headers: bearer(token) }, accountAnswer);
  if (!answer.ok) return answer;
  const { id, username, business_name: business } = answer.value;
  return platformOk({ id: id ?? username, name: oneLine(business ?? '') || username, username });
}

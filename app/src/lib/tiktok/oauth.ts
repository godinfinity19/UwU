import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { after, type RenewableTokens, type TokenRenewal } from '@/lib/publishing/tokens';
import { oneLine } from '@/lib/text';

import { bearer, TIKTOK_API, tiktokCall, tiktokCodeError, tiktokErrorOf } from './api';

/**
 * ── A person's TikTok sign-in (ADR-118) ──────────────────────────────────────
 *
 * Login Kit for Web and the user access token pages (developers.tiktok.com, read 2026-11-18): the dialog at
 * `www.tiktok.com/v2/auth/authorize/` with a state; the code (URL-decoded) exchanged at `/v2/oauth/token/` with the
 * client secret, as a form (`code_verifier` is asked of mobile and desktop apps only); an access token that lives 2
 * hours and a refresh token that lives 180 days and is replaced at every renewal, the old one stopping at once; the
 * token revoked at `/v2/oauth/revoke/` when the account is disconnected. Scopes: `user.info.basic` to name the
 * account, `video.publish` to post (Direct Post and the creator's settings), `video.upload` to leave a draft in the
 * creator's inbox (ADR-126). Each must be added to the app on TikTok's developer portal before it is asked for here.
 */

export const TIKTOK_AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN_URL = `${TIKTOK_API}/v2/oauth/token/`;
const REVOKE_URL = `${TIKTOK_API}/v2/oauth/revoke/`;

export const TIKTOK_SCOPES = ['user.info.basic', 'video.publish', 'video.upload'] as const;

export type TikTokApp = { readonly clientKey: string; readonly clientSecret: string };

/** TikTok's dialog for this person, with the state the callback checks. */
export function tiktokAuthorizeUrl(input: { readonly clientKey: string; readonly redirectUri: string; readonly state: string }): string {
  const params = new URLSearchParams({
    client_key: input.clientKey,
    scope: TIKTOK_SCOPES.join(','),
    response_type: 'code',
    redirect_uri: input.redirectUri,
    state: input.state,
  });
  return `${TIKTOK_AUTHORIZE_URL}?${params.toString()}`;
}

const tokenAnswer = z.union([
  z.object({
    access_token: z.string().min(1).max(4096),
    expires_in: z.number().int().positive(),
    refresh_token: z.string().min(1).max(4096),
    refresh_expires_in: z.number().int().positive(),
    open_id: z.string().min(1).max(128),
    scope: z.string().max(2000).optional(),
  }),
  z.object({ error: z.string().max(200), error_description: z.string().max(2000).optional() }),
]);

type TokenAnswer = z.infer<typeof tokenAnswer>;

export type TikTokSignIn = RenewableTokens & { readonly openId: string; readonly scopes: readonly string[] };

/** A token answer as tokens, or TikTok's refusal (it can answer an error with HTTP 200). */
function tokensOf(answer: TokenAnswer, nowMs: number): PlatformResult<TikTokSignIn> {
  if ('error' in answer) return platformFail(tiktokCodeError(answer.error, answer.error_description ?? '', 200));
  return platformOk({
    accessToken: answer.access_token,
    accessExpiresAt: after(nowMs, answer.expires_in),
    refreshToken: answer.refresh_token,
    refreshExpiresAt: after(nowMs, answer.refresh_expires_in),
    openId: answer.open_id,
    scopes: (answer.scope ?? '').split(',').map((scope) => scope.trim()).filter(Boolean),
  });
}

/** The code from TikTok's dialog, exchanged for this person's tokens. */
export async function exchangeTikTokCode(input: {
  readonly app: TikTokApp;
  readonly redirectUri: string;
  readonly code: string;
  readonly nowMs: number;
}): Promise<PlatformResult<TikTokSignIn>> {
  const answer = await platformCall(
    {
      url: TOKEN_URL,
      method: 'POST',
      form: {
        client_key: input.app.clientKey,
        client_secret: input.app.clientSecret,
        code: input.code,
        grant_type: 'authorization_code',
        redirect_uri: input.redirectUri,
      },
    },
    tokenAnswer,
    tiktokErrorOf,
  );
  return answer.ok ? tokensOf(answer.value, input.nowMs) : answer;
}

/** A new access token and a new refresh token from the refresh token; the one sent stops working. */
export async function renewTikTokToken(app: TikTokApp, refreshToken: string, nowMs: number): Promise<PlatformResult<TokenRenewal>> {
  const answer = await platformCall(
    {
      url: TOKEN_URL,
      method: 'POST',
      form: { client_key: app.clientKey, client_secret: app.clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken },
    },
    tokenAnswer,
    tiktokErrorOf,
  );
  if (!answer.ok) return answer;
  const tokens = tokensOf(answer.value, nowMs);
  if (!tokens.ok) return tokens;
  const { accessToken, accessExpiresAt, refreshToken: next, refreshExpiresAt } = tokens.value;
  return platformOk({ accessToken, accessExpiresAt, refreshToken: next, refreshExpiresAt });
}

/** The access token revoked at TikTok, when the account is disconnected. */
export async function revokeTikTokToken(app: TikTokApp, token: string): Promise<PlatformResult<void>> {
  const answer = await platformCall(
    { url: REVOKE_URL, method: 'POST', form: { client_key: app.clientKey, client_secret: app.clientSecret, token } },
    z.unknown(),
    tiktokErrorOf,
  );
  return answer.ok ? platformOk(undefined) : answer;
}

const userAnswer = z.object({
  user: z.object({ open_id: z.string().min(1).max(128), display_name: z.string().max(300).optional(), avatar_url: z.string().max(2000).optional() }),
});

export type TikTokUser = { readonly openId: string; readonly name: string };

/** The account the person signed in with, by its display name. */
export async function readTikTokUser(token: string): Promise<PlatformResult<TikTokUser>> {
  const answer = await tiktokCall({ url: `${TIKTOK_API}/v2/user/info/?fields=open_id,display_name`, method: 'GET', headers: bearer(token) }, userAnswer);
  if (!answer.ok) return answer;
  const { open_id: openId, display_name: name } = answer.value.user;
  return platformOk({ openId, name: oneLine(name ?? '') || 'TikTok' });
}

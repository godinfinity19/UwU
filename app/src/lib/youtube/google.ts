import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformError, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { after, type RenewableTokens, type TokenRenewal } from '@/lib/publishing/tokens';
import { oneLine } from '@/lib/text';

/**
 * ── A person's Google sign-in, for publishing to YouTube (ADR-118) ───────────
 *
 * Google's OAuth 2.0 for web server applications (developers.google.com/identity/protocols/oauth2/web-server, read
 * 2026-11-18): the consent dialog with `access_type=offline` and `prompt=consent`, so a refresh token is issued
 * every time, and PKCE (S256); the code exchanged at the token endpoint with the client's secret; an access token
 * renewed from the refresh token, which Google does not rotate; and the grant revoked when the channel is
 * disconnected. Two scopes: `youtube.upload` to publish, `youtube.readonly` to name the channel. A person can
 * untick a scope on Google's screen, so the callback checks the upload scope was granted.
 * While the Google project's consent screen is in "Testing", Google ends every refresh token after 7 days.
 */

export const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const YOUTUBE_SCOPES = [YOUTUBE_UPLOAD_SCOPE, YOUTUBE_READ_SCOPE] as const;

export type GoogleApp = { readonly clientId: string; readonly clientSecret: string };

/** Google's consent dialog for this person: offline access, the consent screen every time, and the PKCE challenge. */
export function googleAuthorizeUrl(input: { readonly clientId: string; readonly redirectUri: string; readonly state: string; readonly challenge: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
  });
  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

const googleErrorSchema = z.object({
  error: z.union([
    z.string().max(200),
    z.object({
      code: z.number().optional(),
      message: z.string().max(2000).optional(),
      status: z.string().max(100).optional(),
      errors: z.array(z.object({ reason: z.string().max(200).optional(), message: z.string().max(2000).optional() })).max(20).optional(),
    }),
  ]),
  error_description: z.string().max(2000).optional(),
});

/** Too many calls or uploads: the project's quota, a person's rate, or YouTube's uploads for the day. */
const LIMIT_REASONS = new Set(['quotaExceeded', 'rateLimitExceeded', 'userRateLimitExceeded', 'uploadLimitExceeded', 'dailyLimitExceeded']);
/** A grant that no longer works: revoked, expired, or a refresh token Google ended (a "Testing" project's 7 days). */
const EXPIRED_GRANTS = new Set(['invalid_grant', 'unauthorized_client']);

/** What Google's error answer means for the caller: the OAuth endpoint's and the API's both. Exported for its tests. */
export function googleErrorOf(status: number, text: string, headers: Headers = new Headers()): PlatformError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = googleErrorSchema.safeParse(parsed);
  if (!shape.success) return status === 401 ? { kind: 'expired', detail: `HTTP ${status}` } : { kind: 'rejected', status, code: null, detail: oneLine(text) || `HTTP ${status}` };
  const { error, error_description: description } = shape.data;
  if (typeof error === 'string') {
    const detail = oneLine(description ?? error);
    if (EXPIRED_GRANTS.has(error)) return { kind: 'expired', detail };
    if (error === 'access_denied') return { kind: 'permission', detail };
    return { kind: 'rejected', status, code: null, detail };
  }
  const reason = error.errors?.find((entry) => entry.reason)?.reason ?? '';
  const detail = oneLine(error.message ?? reason) || `HTTP ${status}`;
  if (status === 401) return { kind: 'expired', detail };
  if (LIMIT_REASONS.has(reason)) return limited(PLATFORM_POLICY.google, reason, detail, headers);
  if (status === 403) return { kind: 'permission', detail };
  return { kind: 'rejected', status, code: error.code ?? null, detail };
}

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).max(4096).optional(),
  scope: z.string().max(4000).optional(),
});

export type GoogleSignIn = RenewableTokens & { readonly scopes: readonly string[] };

/** The code from Google's dialog, exchanged for this person's tokens; a sign-in without a refresh token is refused. */
export async function exchangeGoogleCode(input: {
  readonly app: GoogleApp;
  readonly redirectUri: string;
  readonly code: string;
  readonly verifier: string;
  readonly nowMs: number;
}): Promise<PlatformResult<GoogleSignIn>> {
  const answer = await platformCall(
    {
      url: GOOGLE_TOKEN_URL,
      method: 'POST',
      form: {
        code: input.code,
        client_id: input.app.clientId,
        client_secret: input.app.clientSecret,
        redirect_uri: input.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: input.verifier,
      },
    },
    tokenAnswer,
    googleErrorOf,
  );
  if (!answer.ok) return answer;
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken, scope } = answer.value;
  if (!refreshToken) return platformFail({ kind: 'malformed', detail: 'Google issued no refresh token.' });
  return platformOk({
    accessToken,
    accessExpiresAt: after(input.nowMs, expiresIn),
    refreshToken,
    refreshExpiresAt: null,
    scopes: (scope ?? '').split(' ').filter(Boolean),
  });
}

/** A new access token from the refresh token; Google keeps the same refresh token. */
export async function renewGoogleToken(app: GoogleApp, refreshToken: string, nowMs: number): Promise<PlatformResult<TokenRenewal>> {
  const answer = await platformCall(
    {
      url: GOOGLE_TOKEN_URL,
      method: 'POST',
      form: { client_id: app.clientId, client_secret: app.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' },
    },
    tokenAnswer,
    googleErrorOf,
  );
  if (!answer.ok) return answer;
  return platformOk({
    accessToken: answer.value.access_token,
    accessExpiresAt: after(nowMs, answer.value.expires_in),
    refreshToken: null,
    refreshExpiresAt: null,
  });
}

/** The grant revoked at Google: revoking the refresh token ends every access token issued from it. */
export async function revokeGoogleToken(token: string): Promise<PlatformResult<void>> {
  const answer = await platformCall({ url: GOOGLE_REVOKE_URL, method: 'POST', form: { token } }, z.unknown(), googleErrorOf);
  return answer.ok ? platformOk(undefined) : answer;
}

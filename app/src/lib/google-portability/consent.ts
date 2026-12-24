import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { after, type RenewableTokens, type TokenRenewal } from '@/lib/publishing/tokens';
import { GOOGLE_AUTHORIZE_URL, GOOGLE_TOKEN_URL, googleErrorOf, revokeGoogleToken, type GoogleApp } from '@/lib/youtube/google';

/**
 * ── A person's consent to export their own public videos from Google ─────────
 *
 * Google's ordinary web server flow with PKCE, for one scope (developers.google.com/data-portability, read
 * 2026-12-24). The scope travels with no other and the request never carries `include_granted_scopes`, which Google
 * refuses here, so this is the only consent address of ours that may name it (`consent-scope.test.ts`). The person
 * chooses on Google's screen how long the grant lasts, and every exchange and renewal says how long is left of it.
 * Not here yet: no page opens the dialog, no callback takes the code, and no token is kept.
 */

export const PORTABILITY_SCOPE = 'https://www.googleapis.com/auth/dataportability.youtube.public_videos';

const DAY_SECONDS = 86_400;

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive().max(DAY_SECONDS),
  refresh_token: z.string().min(1).max(4096).optional(),
  refresh_token_expires_in: z.number().int().positive().max(366 * DAY_SECONDS).optional(),
  scope: z.string().max(4000).optional(),
});

const tokenCall = (form: Readonly<Record<string, string>>): Promise<PlatformResult<z.infer<typeof tokenAnswer>>> =>
  platformCall({ url: GOOGLE_TOKEN_URL, method: 'POST', form }, tokenAnswer, googleErrorOf);

const grantEnd = (nowMs: number, seconds: number | undefined): string | null => (seconds === undefined ? null : after(nowMs, seconds));

/** Google's consent dialog for this person: offline access, the consent screen every time, and the PKCE challenge. */
export function portabilityConsentUrl(input: { readonly clientId: string; readonly redirectUri: string; readonly state: string; readonly challenge: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: PORTABILITY_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
  });
  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

/** The code from Google's dialog, exchanged for this person's tokens; a grant without the scope is refused. */
export async function exchangePortabilityCode(input: {
  readonly app: GoogleApp;
  readonly redirectUri: string;
  readonly code: string;
  readonly verifier: string;
  readonly nowMs: number;
}): Promise<PlatformResult<RenewableTokens>> {
  const answer = await tokenCall({
    code: input.code,
    client_id: input.app.clientId,
    client_secret: input.app.clientSecret,
    redirect_uri: input.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: input.verifier,
  });
  if (!answer.ok) return answer;
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken, refresh_token_expires_in: grantSeconds, scope } = answer.value;
  if (!(scope ?? '').split(' ').includes(PORTABILITY_SCOPE)) return platformFail({ kind: 'permission', detail: 'The export of public videos was not granted.' });
  if (!refreshToken) return platformFail({ kind: 'malformed', detail: 'Google issued no refresh token.' });
  return platformOk({ accessToken, accessExpiresAt: after(input.nowMs, expiresIn), refreshToken, refreshExpiresAt: grantEnd(input.nowMs, grantSeconds) });
}

/** A new access token from the refresh token, which Google keeps; the grant's end moves when the person prolongs it. */
export async function renewPortabilityToken(app: GoogleApp, refreshToken: string, nowMs: number): Promise<PlatformResult<TokenRenewal>> {
  const answer = await tokenCall({ client_id: app.clientId, client_secret: app.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' });
  if (!answer.ok) return answer;
  return platformOk({
    accessToken: answer.value.access_token,
    accessExpiresAt: after(nowMs, answer.value.expires_in),
    refreshToken: null,
    refreshExpiresAt: grantEnd(nowMs, answer.value.refresh_token_expires_in),
  });
}

/**
 * The grant revoked at Google's OAuth endpoint, only when the person asks. Google removes with it every scope the
 * project holds for that person, the YouTube connection's among them (developers.google.com/identity/protocols/
 * oauth2/web-server, token revocation, read 2026-12-24), so whoever calls this tells them so first.
 */
export function revokePortabilityGrant(token: string): Promise<PlatformResult<void>> {
  return revokeGoogleToken(token);
}

import 'server-only';

import { z } from 'zod';

import { challengeOf, newState, newVerifier, sameState } from '@/lib/publishing/connect-state';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { seal, unseal } from '@/lib/publishing/sealed';
import { GOOGLE_AUTHORIZE_URL, GOOGLE_TOKEN_URL, googleErrorOf, type GoogleApp } from '@/lib/youtube/google';

/**
 * ── Signing in with Google on our own domain (ISSUES INF-30, 2026-11-21) ─────
 *
 * Supabase's own Google flow sends Google back to `<project>.supabase.co`, which would put a domain we cannot prove
 * is ours into the Google project whose verification is under review (`W-120`). So the dialog goes back to the
 * dashboard instead: Google's web-server flow with PKCE (S256), the company's one Google client (the same as
 * YouTube's, on the domain Google already verified), and the scopes of a sign-in alone (`openid email profile`,
 * no offline access). The callback exchanges the code for Google's ID token and hands it to Supabase
 * (`signInWithIdToken`), which checks its signature and audience. A nonce rides along: Google is sent its SHA-256
 * in hex and puts that in the token, and Supabase is given the nonce itself and compares the two, so a token taken
 * from another sign-in is refused. State, verifier, nonce and the landing page wait in a cookie sealed for the
 * callback's path alone, as the platforms' sign-ins do (ADR-118).
 */

export const GOOGLE_SIGN_IN_COOKIE = 'uwu_google_signin';
/** The path the cookie is sent on: the callback's, and no other. */
export const GOOGLE_SIGN_IN_PATH = '/auth/google';
/** Where Google sends the person back, under the dashboard's origin; registered on the company's Google client. */
export const GOOGLE_SIGN_IN_CALLBACK = `${GOOGLE_SIGN_IN_PATH}/callback`;
/** How long a sign-in may take, from opening Google's dialog to coming back. */
export const GOOGLE_SIGN_IN_TTL_MS = 10 * 60_000;
const SCOPES = 'openid email profile';
const CODE_MAX = 4096;

const sealedSchema = z.object({
  state: z.string().min(32).max(128),
  verifier: z.string().min(43).max(128),
  nonce: z.string().min(32).max(128),
  next: z.string().max(512),
});

export type GoogleReturn = { readonly code: string; readonly verifier: string; readonly nonce: string; readonly next: string };

/** A sign-in the person cancelled on Google's screen, with where it was going. */
type Cancelled = { readonly denied: true; readonly next: string };

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Google's dialog for a sign-in, and what the callback needs, sealed for its cookie. */
export async function openGoogleSignIn(input: {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly next: string;
}): Promise<{ readonly url: string; readonly sealed: string }> {
  const state = newState();
  const verifier = newVerifier();
  const nonce = newState();
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: SCOPES,
    prompt: 'select_account',
    state,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: 'S256',
    nonce: await sha256Hex(nonce),
  });
  return { url: `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`, sealed: seal({ state, verifier, nonce, next: input.next }, GOOGLE_SIGN_IN_TTL_MS) };
}

/**
 * What came back from Google, read against the sealed cookie: the code with its verifier, nonce and landing page;
 * `denied`, with the landing page, when the person cancelled on Google's screen; null for anything else (no cookie,
 * another state, no code).
 */
export function readGoogleReturn(url: URL, sealed: string | undefined): GoogleReturn | Cancelled | null {
  const expected = unseal(sealed, sealedSchema);
  const state = url.searchParams.get('state');
  if (!expected || !state || !sameState(state, expected.state)) return null;
  if (url.searchParams.has('error')) return { denied: true, next: expected.next };
  const code = url.searchParams.get('code');
  if (!code || code.length > CODE_MAX) return null;
  return { code, verifier: expected.verifier, nonce: expected.nonce, next: expected.next };
}

const tokenAnswer = z.object({ id_token: z.string().min(1).max(8192).optional() });

/** The code exchanged at Google for this person's ID token; the access token that comes with it is dropped. */
export async function exchangeForIdToken(input: {
  readonly app: GoogleApp;
  readonly redirectUri: string;
  readonly code: string;
  readonly verifier: string;
}): Promise<PlatformResult<string>> {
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
  const idToken = answer.value.id_token;
  return idToken ? platformOk(idToken) : platformFail({ kind: 'malformed', detail: 'Google issued no ID token.' });
}

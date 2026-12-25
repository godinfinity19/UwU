import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { challengeOf } from '@/lib/publishing/connect-state';
import { seal } from '@/lib/publishing/sealed';

import { exchangeForIdToken, openGoogleSignIn, readGoogleReturn } from './google-sign-in';

/**
 * Signing in with Google on our own domain (ISSUES INF-30): Google's dialog with PKCE, a state and a nonce sealed
 * in a cookie for the callback alone, and Google's ID token handed to Supabase. What it promises: the dialog asks
 * for the sign-in scopes only (no offline access), the callback takes a code only with the state it sealed, a
 * cancelled sign-in reads as cancelled, and the exchange sends the verifier and keeps only the ID token.
 */

const KEY = new Uint8Array(32).fill(7);
const APP = { clientId: 'client-123.apps.googleusercontent.com', clientSecret: 'secret-for-tests' };
const REDIRECT = 'https://dashboard.uwumat9.com/auth/google/callback';
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Sealed = { state: string; verifier: string; nonce: string; next: string };

/** What the cookie holds, read back the way the callback reads it. */
function opened(sealed: string): Sealed {
  const back = readGoogleReturn(new URL(`${REDIRECT}?code=probe&state=${encodeURIComponent(stateOf(sealed))}`), sealed);
  if (back === null || 'denied' in back) throw new Error('the sealed cookie did not open');
  return { state: stateOf(sealed), verifier: back.verifier, nonce: back.nonce, next: back.next };
}

let lastUrl = '';
function stateOf(sealed: string): string {
  void sealed;
  return new URL(lastUrl).searchParams.get('state') ?? '';
}

beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('openGoogleSignIn', () => {
  it('asks Google for the sign-in scopes alone, with PKCE and a hashed nonce, and comes back to our own domain', async () => {
    const started = await openGoogleSignIn({ clientId: APP.clientId, redirectUri: REDIRECT, next: '/invite/9f2c' });
    lastUrl = started.url;
    const url = new URL(started.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const params = url.searchParams;
    expect(params.get('client_id')).toBe(APP.clientId);
    expect(params.get('redirect_uri')).toBe(REDIRECT);
    expect(params.get('response_type')).toBe('code');
    expect(params.get('scope')).toBe('openid email profile');
    expect(params.get('prompt')).toBe('select_account');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.has('access_type')).toBe(false);

    const sealed = opened(started.sealed);
    expect(sealed.next).toBe('/invite/9f2c');
    expect(params.get('code_challenge')).toBe(await challengeOf(sealed.verifier));
    // Supabase checks the ID token's nonce against the SHA-256 of the one it is handed: Google gets the hash
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sealed.nonce));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(params.get('nonce')).toBe(hex);
  });

  it('opens a new state, verifier and nonce every time', async () => {
    const first = await openGoogleSignIn({ clientId: APP.clientId, redirectUri: REDIRECT, next: '/overview' });
    const second = await openGoogleSignIn({ clientId: APP.clientId, redirectUri: REDIRECT, next: '/overview' });
    const [a, b] = [new URL(first.url).searchParams, new URL(second.url).searchParams];
    for (const name of ['state', 'code_challenge', 'nonce']) expect(a.get(name), name).not.toBe(b.get(name));
  });
});

describe('readGoogleReturn', () => {
  const sealedFor = (state: string): string =>
    seal({ state, verifier: 'v'.repeat(43), nonce: 'n'.repeat(43), next: '/overview' }, 10 * 60_000);
  const STATE = 's'.repeat(43);
  const back = (query: string, sealed: string | undefined) => readGoogleReturn(new URL(`${REDIRECT}?${query}`), sealed);

  it('takes the code with the state it sealed', () => {
    expect(back(`code=abc&state=${STATE}`, sealedFor(STATE))).toEqual({ code: 'abc', verifier: 'v'.repeat(43), nonce: 'n'.repeat(43), next: '/overview' });
  });

  it('takes nothing without its cookie, with another state, or with a cookie that is not ours', () => {
    expect(back(`code=abc&state=${STATE}`, undefined)).toBeNull();
    expect(back(`code=abc&state=${'x'.repeat(43)}`, sealedFor(STATE))).toBeNull();
    expect(back(`code=abc&state=${STATE}`, 'not-a-sealed-cookie')).toBeNull();
  });

  it('reads a sign-in the person cancelled on Google as cancelled, with where it was going, and a missing or oversized code as nothing', () => {
    expect(back(`error=access_denied&state=${STATE}`, sealedFor(STATE))).toEqual({ denied: true, next: '/overview' });
    expect(back(`state=${STATE}`, sealedFor(STATE))).toBeNull();
    expect(back(`code=${'c'.repeat(5000)}&state=${STATE}`, sealedFor(STATE))).toBeNull();
  });
});

describe('exchangeForIdToken', () => {
  it('sends the code with its verifier and the client secret, and keeps only the ID token', async () => {
    const seen: { url: string; body: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({ url, body: String(init.body) });
      return json({ access_token: 'ya29.x', expires_in: 3599, id_token: 'header.payload.signature', scope: 'openid email profile', token_type: 'Bearer' });
    });
    const answer = await exchangeForIdToken({ app: APP, redirectUri: REDIRECT, code: 'the-code', verifier: 'v'.repeat(43) });
    expect(answer).toEqual({ ok: true, value: 'header.payload.signature' });
    expect(seen[0]?.url).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(seen[0]?.body);
    expect(Object.fromEntries(form)).toMatchObject({
      code: 'the-code',
      code_verifier: 'v'.repeat(43),
      client_id: APP.clientId,
      client_secret: APP.clientSecret,
      redirect_uri: REDIRECT,
      grant_type: 'authorization_code',
    });
  });

  it('refuses an answer without an ID token', async () => {
    vi.stubGlobal('fetch', async () => json({ access_token: 'ya29.x', expires_in: 3599 }));
    const answer = await exchangeForIdToken({ app: APP, redirectUri: REDIRECT, code: 'the-code', verifier: 'v'.repeat(43) });
    expect(answer.ok).toBe(false);
  });
});

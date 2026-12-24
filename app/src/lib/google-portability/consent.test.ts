import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { portabilityConsentUrl, exchangePortabilityCode, renewPortabilityToken, revokePortabilityGrant } = await import('.');
const { standInGoogle } = await import('./stand-in');

const APP = { clientId: 'client-id.apps.googleusercontent.com', clientSecret: 'client-words' };
const REDIRECT = 'https://dashboard.example.com/auth/youtube-export/callback';
const SCOPE = 'https://www.googleapis.com/auth/dataportability.youtube.public_videos';
const NOW = Date.parse('2026-12-24T06:00:00.000Z');

function google() {
  const stand = standInGoogle();
  vi.stubGlobal('fetch', stand.fetch);
  return stand;
}

const exchange = () => exchangePortabilityCode({ app: APP, redirectUri: REDIRECT, code: '4/abc', verifier: 'v'.repeat(43), nowMs: NOW });

const TOKENS = { access_token: 'access-9', expires_in: 3599, refresh_token: 'refresh-9', refresh_token_expires_in: 2_592_000, scope: SCOPE };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the Data Portability consent', () => {
  it('asks for the one scope alone, offline, with an S256 challenge, and for no earlier grant', () => {
    const url = new URL(portabilityConsentUrl({ clientId: APP.clientId, redirectUri: REDIRECT, state: 's'.repeat(43), challenge: 'c'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: APP.clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state: 's'.repeat(43),
      code_challenge: 'c'.repeat(43),
      code_challenge_method: 'S256',
    });
  });
});

describe('the exchange of the code', () => {
  it('keeps both tokens, with the end of the access and the end of the grant the person chose', async () => {
    const stand = google();
    expect(await exchange()).toEqual({
      ok: true,
      value: { accessToken: 'access-1', accessExpiresAt: '2026-12-24T06:59:59.000Z', refreshToken: 'refresh-1', refreshExpiresAt: '2027-01-23T06:00:00.000Z' },
    });
    expect(Object.fromEntries(new URLSearchParams(String(stand.calls[0]?.init.body)))).toEqual({
      code: '4/abc',
      client_id: APP.clientId,
      client_secret: APP.clientSecret,
      redirect_uri: REDIRECT,
      grant_type: 'authorization_code',
      code_verifier: 'v'.repeat(43),
    });
  });

  it('is refused when the person unticked the one scope', async () => {
    google().answerNext(200, { ...TOKENS, scope: '' });
    expect(await exchange()).toMatchObject({ ok: false, error: { kind: 'permission' } });
  });

  it('is refused when Google issued no refresh token, for an export outlasts the hour an access token lives', async () => {
    google().answerNext(200, { ...TOKENS, refresh_token: undefined });
    expect(await exchange()).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('reads a used code as an expired grant', async () => {
    google().answerNext(400, { error: 'invalid_grant', error_description: 'Malformed auth code.' });
    expect(await exchange()).toEqual({ ok: false, error: { kind: 'expired', detail: 'Malformed auth code.' } });
  });

  it.each([
    ['an access token too long', { access_token: 'a'.repeat(4097) }],
    ['a refresh token too long', { refresh_token: 'r'.repeat(4097) }],
    ['scopes too long', { scope: `${SCOPE} ${'x'.repeat(4000)}` }],
    ['an access that outlives a day', { expires_in: 86_401 }],
    ['a grant that outlives a year', { refresh_token_expires_in: 1e12 }],
  ])('reads %s as a malformed answer', async (_, hostile) => {
    google().answerNext(200, { ...TOKENS, ...hostile });
    expect(await exchange()).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });
});

describe('the renewal of an access token', () => {
  it('reads the grant’s new end, so a person who prolonged it is seen, and keeps the same refresh token', async () => {
    const stand = google();
    await exchange();
    stand.prolong();
    expect(await renewPortabilityToken(APP, 'refresh-1', NOW)).toEqual({
      ok: true,
      value: { accessToken: 'access-2', accessExpiresAt: '2026-12-24T06:59:59.000Z', refreshToken: null, refreshExpiresAt: '2027-06-22T06:00:00.000Z' },
    });
  });

  it('knows no end when Google names none', async () => {
    google().answerNext(200, { access_token: 'access-9', expires_in: 3599 });
    expect(await renewPortabilityToken(APP, 'refresh-1', NOW)).toMatchObject({ ok: true, value: { refreshExpiresAt: null } });
  });

  it('reads a revoked grant as expired', async () => {
    google();
    await exchange();
    expect(await revokePortabilityGrant('refresh-1')).toEqual({ ok: true, value: undefined });
    expect(await renewPortabilityToken(APP, 'refresh-1', NOW)).toMatchObject({ ok: false, error: { kind: 'expired' } });
  });
});

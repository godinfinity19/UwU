import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { googleAuthorizeUrl, googleErrorOf, exchangeGoogleCode, renewGoogleToken, YOUTUBE_UPLOAD_SCOPE } = await import('./google');
const { youtubeInsertBody, isUploadSession, youtubeStateOf, uploadYouTubeVideo, readOwnChannel } = await import('./videos');

/**
 * YouTube at its boundary (ADR-118), against Google's own pages (read 2026-11-18): the consent dialog asks for
 * offline access with PKCE; Google's refusals read as the shared kinds; a video goes up with the visibility that was
 * chosen; the clip and the token go only to Google's own upload session; and a video's status reads as processing,
 * published or failed. `fetch` is a fake that records every request.
 */

const APP = { clientId: 'client-id.apps.googleusercontent.com', clientSecret: 'client-words' };
const NOW = Date.parse('2026-11-18T09:00:00.000Z');
const SESSION = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=xa298sd_f&part=snippet,status';

type Call = { url: string; init: RequestInit };

function fakeFetch(answers: readonly ((call: Call) => Response)[]): Call[] {
  const calls: Call[] = [];
  let next = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    const answer = answers[next] ?? answers[answers.length - 1];
    next += 1;
    if (!answer) throw new Error('no answer');
    return answer(call);
  });
  return calls;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const clip = (bytes: number[]) => ({
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  }),
  length: bytes.length,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('googleAuthorizeUrl', () => {
  it('asks for offline access, the consent screen every time, both scopes and an S256 challenge', () => {
    const url = new URL(googleAuthorizeUrl({ clientId: APP.clientId, redirectUri: 'https://dashboard.example.com/auth/youtube/callback', state: 's'.repeat(43), challenge: 'c'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      access_type: 'offline',
      prompt: 'consent',
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: 'c'.repeat(43),
      scope: `${YOUTUBE_UPLOAD_SCOPE} https://www.googleapis.com/auth/youtube.readonly`,
    });
  });
});

describe('googleErrorOf', () => {
  it('reads an ended grant as expired, a quota as a limit, and a refused scope as a permission', () => {
    expect(googleErrorOf(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }))).toEqual({ kind: 'expired', detail: 'Token has been expired or revoked.' });
    expect(googleErrorOf(403, JSON.stringify({ error: { code: 403, message: 'Daily limit', errors: [{ reason: 'quotaExceeded' }] } }))).toMatchObject({ kind: 'limit' });
    expect(googleErrorOf(403, JSON.stringify({ error: { code: 403, message: 'Insufficient permission', errors: [{ reason: 'insufficientPermissions' }] } }))).toMatchObject({ kind: 'permission' });
    expect(googleErrorOf(401, JSON.stringify({ error: { code: 401, message: 'Invalid Credentials' } }))).toMatchObject({ kind: 'expired' });
    expect(googleErrorOf(400, JSON.stringify({ error: { code: 400, message: 'Bad title', errors: [{ reason: 'invalidTitle' }] } }))).toEqual({ kind: 'rejected', status: 400, code: 400, detail: 'Bad title' });
  });
});

describe('the token endpoint', () => {
  it('exchanges a code with its verifier and keeps the refresh token Google issued', async () => {
    const calls = fakeFetch([() => json({ access_token: 'access-1', expires_in: 3599, refresh_token: 'refresh-1', scope: `${YOUTUBE_UPLOAD_SCOPE} https://www.googleapis.com/auth/youtube.readonly` })]);
    const signIn = await exchangeGoogleCode({ app: APP, redirectUri: 'https://dashboard.example.com/auth/youtube/callback', code: '4/abc', verifier: 'v'.repeat(43), nowMs: NOW });
    expect(signIn).toEqual({
      ok: true,
      value: { accessToken: 'access-1', accessExpiresAt: '2026-11-18T09:59:59.000Z', refreshToken: 'refresh-1', refreshExpiresAt: null, scopes: [YOUTUBE_UPLOAD_SCOPE, 'https://www.googleapis.com/auth/youtube.readonly'] },
    });
    const form = new URLSearchParams(String(calls[0]?.init.body));
    expect(form.get('code_verifier')).toBe('v'.repeat(43));
    expect(form.get('grant_type')).toBe('authorization_code');
  });

  it('refuses a sign-in that came without a refresh token', async () => {
    fakeFetch([() => json({ access_token: 'access-1', expires_in: 3599 })]);
    const signIn = await exchangeGoogleCode({ app: APP, redirectUri: 'https://x.example/cb', code: 'c', verifier: 'v'.repeat(43), nowMs: NOW });
    expect(signIn).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('renews an access token and keeps the same refresh token', async () => {
    fakeFetch([() => json({ access_token: 'access-2', expires_in: 3600 })]);
    expect(await renewGoogleToken(APP, 'refresh-1', NOW)).toEqual({ ok: true, value: { accessToken: 'access-2', accessExpiresAt: '2026-11-18T10:00:00.000Z', refreshToken: null, refreshExpiresAt: null } });
  });

  it('reads a revoked refresh token as expired, so the account asks for a new sign-in', async () => {
    fakeFetch([() => json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400)]);
    expect(await renewGoogleToken(APP, 'refresh-1', NOW)).toMatchObject({ ok: false, error: { kind: 'expired' } });
  });
});

describe('youtubeInsertBody', () => {
  const fields = { title: 'New in the shop', description: 'Words #sale', tags: ['shop', 'sale'], privacy: 'public' as const, madeForKids: false, syntheticMedia: false };

  it('sends the title, the words, the tags and every status field YouTube asks for', () => {
    expect(youtubeInsertBody(fields)).toEqual({
      snippet: { title: 'New in the shop', description: 'Words #sale', tags: ['shop', 'sale'] },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false, containsSyntheticMedia: false },
    });
  });

  it('sends the visibility that was chosen, and never a time for YouTube to hold the video until (BUG-38)', () => {
    expect(youtubeInsertBody({ ...fields, privacy: 'unlisted' }).status).toEqual({
      privacyStatus: 'unlisted',
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: false,
    });
  });
});

describe('isUploadSession', () => {
  it('takes Google’s own upload session and nothing else', () => {
    expect(isUploadSession(SESSION)).toBe(true);
    expect(isUploadSession('https://www.googleapis.com.evil.example/upload/youtube/v3/videos?upload_id=1')).toBe(false);
    expect(isUploadSession('http://www.googleapis.com/upload/youtube/v3/videos?upload_id=1')).toBe(false);
    expect(isUploadSession('https://www.googleapis.com/youtube/v3/videos?upload_id=1')).toBe(false);
    expect(isUploadSession(null)).toBe(false);
  });
});

describe('uploadYouTubeVideo', () => {
  it('opens a session with the metadata, then sends the clip to that session, with the token only to Google', async () => {
    const calls = fakeFetch([() => json({}, 200, { location: SESSION }), () => json({ id: 'dQw4w9WgXcQ', status: { uploadStatus: 'uploaded' } }, 201)]);
    const uploaded = await uploadYouTubeVideo({
      token: 'access-1',
      fields: { title: 'T', description: 'D', tags: [], privacy: 'unlisted', madeForKids: false, syntheticMedia: true },
      clip: clip([1, 2, 3, 4, 5]),
    });
    expect(uploaded).toEqual({ ok: true, value: { videoId: 'dQw4w9WgXcQ' } });
    expect(calls[0]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status');
    expect((calls[0]?.init.headers as Record<string, string>)['x-upload-content-length']).toBe('5');
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ status: { privacyStatus: 'unlisted', containsSyntheticMedia: true } });
    expect(calls[1]?.url).toBe(SESSION);
    expect(calls[1]?.init.method).toBe('PUT');
    for (const call of calls) expect(new URL(call.url).hostname).toBe('www.googleapis.com');
  });

  it('sends nothing on when Google names an upload address that is not its own', async () => {
    const calls = fakeFetch([() => json({}, 200, { location: 'https://evil.example/upload?upload_id=1' })]);
    const uploaded = await uploadYouTubeVideo({ token: 'access-1', fields: { title: 'T', description: '', tags: [], privacy: 'public', madeForKids: false, syntheticMedia: false }, clip: clip([1]) });
    expect(uploaded).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(1);
  });

  it('reads a full quota at the session’s opening as a limit', async () => {
    fakeFetch([() => json({ error: { code: 403, message: 'The request cannot be completed because you have exceeded your quota.', errors: [{ reason: 'quotaExceeded' }] } }, 403)]);
    const uploaded = await uploadYouTubeVideo({ token: 'access-1', fields: { title: 'T', description: '', tags: [], privacy: 'public', madeForKids: false, syntheticMedia: false }, clip: clip([1]) });
    expect(uploaded).toMatchObject({ ok: false, error: { kind: 'limit' } });
  });
});

describe('youtubeStateOf', () => {
  it('reads processing, published and refused from a video’s status', () => {
    expect(youtubeStateOf({ uploadStatus: 'uploaded' })).toEqual({ state: 'processing', reason: null });
    expect(youtubeStateOf({ uploadStatus: 'processed' })).toEqual({ state: 'published', reason: null });
    expect(youtubeStateOf({ uploadStatus: 'rejected', rejectionReason: 'duplicate' })).toEqual({ state: 'failed', reason: 'duplicate' });
    expect(youtubeStateOf(undefined)).toMatchObject({ state: 'failed' });
  });
});

describe('readOwnChannel', () => {
  const MEDIUM = 'https://yt3.ggpht.com/ytc/AIdro_abc=s240-c-k-c0x00ffffff-no-rj';
  const SMALL = 'https://yt3.ggpht.com/ytc/AIdro_abc=s88-c-k-c0x00ffffff-no-rj';

  it('names the channel the person signed in with, its picture from the same answer, and none when their account has no channel', async () => {
    const calls = fakeFetch([
      () =>
        json({
          items: [{ id: 'UCa1b2c3d4e5f6g7h8i9j0kL', snippet: { title: 'Corner Shop', customUrl: '@cornershop', thumbnails: { default: { url: SMALL }, medium: { url: MEDIUM } } } }],
        }),
      () => json({ items: [] }),
    ]);
    expect(await readOwnChannel('access-1')).toEqual({ ok: true, value: { id: 'UCa1b2c3d4e5f6g7h8i9j0kL', title: 'Corner Shop', handle: '@cornershop', picture: MEDIUM } });
    expect(await readOwnChannel('access-1')).toEqual({ ok: true, value: null });
    // one call names the channel and its picture: no second request, no other part asked for
    expect(calls[0]?.url).toBe('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true');
  });

  it('keeps the smaller picture when the larger is missing, and none from a host that is not YouTube’s', async () => {
    fakeFetch([
      () => json({ items: [{ id: 'UCa1b2c3d4e5f6g7h8i9j0kL', snippet: { title: 'A', thumbnails: { default: { url: SMALL } } } }] }),
      () => json({ items: [{ id: 'UCa1b2c3d4e5f6g7h8i9j0kL', snippet: { title: 'B', thumbnails: { medium: { url: 'https://evil.example.com/a.jpg' } } } }] }),
      () => json({ items: [{ id: 'UCa1b2c3d4e5f6g7h8i9j0kL', snippet: { title: 'C', thumbnails: { medium: { url: 42 } } } }] }),
      () => json({ items: [{ id: 'UCa1b2c3d4e5f6g7h8i9j0kL', snippet: { title: 'D' } }] }),
    ]);
    expect(await readOwnChannel('access-1')).toMatchObject({ ok: true, value: { title: 'A', picture: SMALL } });
    expect(await readOwnChannel('access-1')).toMatchObject({ ok: true, value: { title: 'B', picture: null } });
    // a picture YouTube described oddly never costs the channel its connection
    expect(await readOwnChannel('access-1')).toMatchObject({ ok: true, value: { title: 'C', picture: null } });
    expect(await readOwnChannel('access-1')).toMatchObject({ ok: true, value: { title: 'D', picture: null } });
  });
});

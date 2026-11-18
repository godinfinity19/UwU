import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { xErrorOf } = await import('./api');
const { exchangeXCode, readXUser, renewXToken, revokeXToken, xAuthorizeUrl } = await import('./oauth');
const { createXPost, uploadXMedia, xLink, xMediaState, xPartSizes } = await import('./posting');

/**
 * X at its boundary (ADR-120), against X's own pages (read 2026-11-18): the sign-in with PKCE and a Basic header,
 * a refresh token kept only when X hands one back, the account read with its handle; the clip uploaded in parts of
 * under 5 MB numbered from 0, then finished; X's processing read in three states; a post that sends only what was
 * chosen; X's refusals read as the shared kinds. `fetch` is a fake that records every request.
 */

const APP = { clientId: 'x-client', clientSecret: 'x-app-words' };
const NOW = Date.parse('2026-11-18T09:00:00.000Z');
const ACCESS = 'x-access';
const MEDIA = '1880028106020515840';

type Call = { url: string; init: RequestInit };

function fakeFetch(answers: readonly ((call: Call) => Response)[]): Call[] {
  const calls: Call[] = [];
  let next = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    const answer = answers[Math.min(next, answers.length - 1)];
    next += 1;
    if (!answer) throw new Error('no answer');
    return answer(call);
  });
  return calls;
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const bytes = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => i % 251);

/** A clip's stream handed out in uneven pieces, as an engine's stream would be. */
const clipOf = (length: number) => ({
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      const data = bytes(length);
      for (let at = 0; at < data.length; at += 1_000_003) controller.enqueue(data.slice(at, at + 1_000_003));
      controller.close();
    },
  }),
  length,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('xErrorOf', () => {
  it('reads an ended sign-in as expired, spent credits and too many calls as a limit, a refused post as a refusal', () => {
    expect(xErrorOf(401, '{}')).toMatchObject({ kind: 'expired' });
    expect(xErrorOf(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Value passed for the token was invalid.' }))).toMatchObject({ kind: 'expired' });
    expect(xErrorOf(429, '')).toMatchObject({ kind: 'limit' });
    expect(xErrorOf(402, JSON.stringify({ title: 'Payment Required', detail: 'credits' }))).toMatchObject({ kind: 'limit' });
    expect(xErrorOf(403, JSON.stringify({ title: 'Forbidden', type: 'https://api.x.com/2/problems/client-forbidden', detail: 'not attached' }))).toMatchObject({ kind: 'permission' });
    expect(xErrorOf(403, JSON.stringify({ title: 'Forbidden', detail: 'You are not allowed to create a Tweet with duplicate content.' }))).toEqual({
      kind: 'rejected',
      status: 403,
      code: null,
      detail: 'Forbidden: You are not allowed to create a Tweet with duplicate content.',
    });
  });
});

describe('the sign-in', () => {
  it('opens X’s dialog with every scope, the state and an S256 challenge', () => {
    const url = new URL(xAuthorizeUrl({ clientId: APP.clientId, redirectUri: 'https://dashboard.example.com/auth/x/callback', state: 's'.repeat(43), challenge: 'c'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://x.com/i/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: 'code',
      scope: 'tweet.read tweet.write users.read media.write offline.access',
      state: 's'.repeat(43),
      code_challenge: 'c'.repeat(43),
      code_challenge_method: 'S256',
    });
  });

  it('exchanges the code with the verifier and a Basic header, and refuses a sign-in that gave no refresh token', async () => {
    const calls = fakeFetch([() => json({ token_type: 'bearer', access_token: ACCESS, expires_in: 7200, refresh_token: 'x-refresh', scope: 'tweet.write users.read' })]);
    const signIn = await exchangeXCode({ app: APP, redirectUri: 'https://x.example.com/cb', code: 'c', verifier: 'v'.repeat(43), nowMs: NOW });
    expect(signIn).toMatchObject({ ok: true, value: { accessExpiresAt: '2026-11-18T11:00:00.000Z', scopes: ['tweet.write', 'users.read'] } });
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe(`Basic ${btoa('x-client:x-app-words')}`);
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]?.init.body)))).toEqual({
      code: 'c',
      grant_type: 'authorization_code',
      redirect_uri: 'https://x.example.com/cb',
      code_verifier: 'v'.repeat(43),
    });
    fakeFetch([() => json({ token_type: 'bearer', access_token: ACCESS, expires_in: 7200 })]);
    expect(await exchangeXCode({ app: APP, redirectUri: 'https://x.example.com/cb', code: 'c', verifier: 'v'.repeat(43), nowMs: NOW })).toMatchObject({
      ok: false,
      error: { kind: 'malformed' },
    });
  });

  it('keeps a new refresh token when a renewal hands one back, and the old one when it does not', async () => {
    fakeFetch([() => json({ access_token: 'x-access-2', expires_in: 7200, refresh_token: 'x-refresh-2' })]);
    expect(await renewXToken(APP, 'x-refresh', NOW)).toMatchObject({ ok: true, value: { accessToken: 'x-access-2', refreshToken: 'x-refresh-2' } });
    fakeFetch([() => json({ access_token: 'x-access-3', expires_in: 7200 })]);
    expect(await renewXToken(APP, 'x-refresh', NOW)).toMatchObject({ ok: true, value: { refreshToken: null } });
  });

  it('revokes the refresh token with the Basic header', async () => {
    const calls = fakeFetch([() => json({ revoked: true })]);
    expect(await revokeXToken(APP, 'x-refresh')).toEqual({ ok: true, value: undefined });
    expect(calls[0]?.url).toBe('https://api.x.com/2/oauth2/revoke');
    expect(String(calls[0]?.init.body)).toBe('token=x-refresh');
  });

  it('reads the account by its id, its name and its handle, and keeps no account whose id is not one', async () => {
    fakeFetch([() => json({ data: { id: '2244994945', name: 'Corner Shop', username: 'cornershop' } })]);
    expect(await readXUser(ACCESS)).toEqual({ ok: true, value: { id: '2244994945', name: 'Corner Shop', username: 'cornershop' } });
    fakeFetch([() => json({ data: { id: '../me', name: 'Corner Shop', username: 'cornershop' } })]);
    expect(await readXUser(ACCESS)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });
});

describe('uploadXMedia', () => {
  it('cuts the clip in parts under X’s 5 MB, and refuses a clip with no length', () => {
    expect(xPartSizes(9 * 1024 * 1024)).toEqual([4 * 1024 * 1024, 4 * 1024 * 1024, 1024 * 1024]);
    expect(xPartSizes(0)).toBeNull();
  });

  it('opens the upload, sends the parts in order from 0 as forms, then finishes and says X is processing', async () => {
    const calls = fakeFetch([
      () => json({ data: { id: MEDIA, media_key: `13_${MEDIA}`, expires_after_secs: 86400 } }),
      () => new Response(null, { status: 204 }),
      () => new Response(null, { status: 204 }),
      () => json({ data: { id: MEDIA, processing_info: { state: 'pending', check_after_secs: 1 } } }),
    ]);
    const length = 5 * 1024 * 1024;
    expect(await uploadXMedia({ token: ACCESS, clip: clipOf(length) })).toEqual({ ok: true, value: { mediaId: MEDIA, media: { state: 'processing' } } });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ media_type: 'video/mp4', total_bytes: length, media_category: 'tweet_video' });
    const parts = calls.slice(1, 3);
    expect(parts.map((call) => call.url)).toEqual([`https://api.x.com/2/media/upload/${MEDIA}/append`, `https://api.x.com/2/media/upload/${MEDIA}/append`]);
    expect(parts.map((call) => (call.init.body as FormData).get('segment_index'))).toEqual(['0', '1']);
    expect(parts.map((call) => ((call.init.body as FormData).get('media') as Blob).size)).toEqual([4 * 1024 * 1024, 1024 * 1024]);
    expect(calls[3]?.url).toBe(`https://api.x.com/2/media/upload/${MEDIA}/finalize`);
    expect(calls.every((call) => new Headers(call.init.headers).get('authorization') === `Bearer ${ACCESS}`)).toBe(true);
  });

  it('stops at a part X refuses, and never finishes the upload', async () => {
    const calls = fakeFetch([() => json({ data: { id: MEDIA } }), () => json({ title: 'Too Many Requests' }, 429)]);
    expect(await uploadXMedia({ token: ACCESS, clip: clipOf(5 * 1024 * 1024) })).toMatchObject({ ok: false, error: { kind: 'limit' } });
    expect(calls).toHaveLength(2);
  });
});

describe('a post on X', () => {
  it('reads X’s processing as ready, processing or failed with its reason, and asks about no id that is not one', async () => {
    const state = (info: unknown) => () => json({ data: { processing_info: info } });
    for (const [info, expected] of [
      [{ state: 'succeeded' }, { state: 'ready' }],
      [{ state: 'in_progress', check_after_secs: 5 }, { state: 'processing' }],
      [{ state: 'failed', error: { message: 'Unsupported video' } }, { state: 'failed', reason: 'Unsupported video' }],
    ] as const) {
      fakeFetch([state(info)]);
      expect(await xMediaState({ token: ACCESS, mediaId: MEDIA })).toEqual({ ok: true, value: expected });
    }
    const calls = fakeFetch([state({ state: 'succeeded' })]);
    expect(await xMediaState({ token: ACCESS, mediaId: '1&command=x' })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(0);
  });

  it('sends the words and the video, and only the choices that narrow who replies or disclose something', async () => {
    const calls = fakeFetch([() => json({ data: { id: '1346889436626259968', text: 'Fresh' } }, 201)]);
    const fields = { text: 'Fresh', replySettings: 'everyone', aiLabel: false, partnership: false } as const;
    expect(await createXPost({ token: ACCESS, mediaId: MEDIA, fields })).toEqual({ ok: true, value: { postId: '1346889436626259968' } });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: 'Fresh', media: { media_ids: [MEDIA] } });
    const narrowed = fakeFetch([() => json({ data: { id: '1346889436626259969' } }, 201)]);
    await createXPost({ token: ACCESS, mediaId: MEDIA, fields: { ...fields, replySettings: 'following', aiLabel: true, partnership: true } });
    expect(JSON.parse(String(narrowed[0]?.init.body))).toEqual({
      text: 'Fresh',
      media: { media_ids: [MEDIA] },
      reply_settings: 'following',
      made_with_ai: true,
      paid_partnership: true,
    });
  });

  it('links a post under its account’s handle, or X’s own form without one', () => {
    expect(xLink('cornershop', '1346889436626259968')).toBe('https://x.com/cornershop/status/1346889436626259968');
    expect(xLink(null, '1346889436626259968')).toBe('https://x.com/i/web/status/1346889436626259968');
  });
});

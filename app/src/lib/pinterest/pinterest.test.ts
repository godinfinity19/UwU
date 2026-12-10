import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { pinterestErrorOf } = await import('./api');
const { exchangePinterestCode, pinterestAuthorizeUrl, readPinterestUser, renewPinterestToken } = await import('./oauth');
const { awaitPinterestMedia, createPin, isPinterestUpload, listPinterestBoards, pinLink, pinterestMediaState, readPinterestBoard, uploadPinterestVideo } =
  await import('./posting');

/**
 * Pinterest at its boundary (ADR-121), against its own pages (read 2026-11-18): the sign-in with a Basic header and a
 * continuous refresh token replaced at each renewal; the account by its id or its username; the boards a page at a
 * time; the clip streamed into Pinterest's own bucket as a form, its parameters first and the file last, and nowhere
 * else; the media read until processed, within a budget; a Pin that carries its cover as Base64. `fetch` records
 * every request.
 */

const APP = { clientId: '1234567', clientSecret: 'pin-app-words' };
const NOW = Date.parse('2026-11-18T09:00:00.000Z');
const ACCESS = 'pina-access';
const MEDIA = '12345678901234567';
const BUCKET = 'https://pinterest-media-upload.s3-accelerate.amazonaws.com/';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

type Call = { url: string; init: RequestInit };

function fakeFetch(answers: readonly ((call: Call) => Response | Promise<Response>)[]): Call[] {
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
const clipOf = (data: Uint8Array) => ({
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < data.length; at += 7) controller.enqueue(data.slice(at, at + 7));
      controller.close();
    },
  }),
  length: data.length,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pinterestErrorOf', () => {
  it('reads an ended token as expired, too many calls as a limit, a refused account as a permission', () => {
    expect(pinterestErrorOf(401, JSON.stringify({ code: 2, message: 'Authentication failed.' }))).toMatchObject({ kind: 'expired' });
    expect(pinterestErrorOf(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid refresh token' }))).toMatchObject({ kind: 'expired' });
    expect(pinterestErrorOf(429, '')).toMatchObject({ kind: 'limit' });
    expect(pinterestErrorOf(403, JSON.stringify({ code: 403, message: 'PINNER_DATA_ACCESS_DENIED' }))).toMatchObject({ kind: 'permission' });
    expect(pinterestErrorOf(400, JSON.stringify({ code: 1, message: 'Invalid parameters.' }))).toEqual({ kind: 'rejected', status: 400, code: 1, detail: 'code 1: Invalid parameters.' });
  });
});

describe('the sign-in', () => {
  it('opens Pinterest’s dialog with every scope a Pin needs and the state', () => {
    const url = new URL(pinterestAuthorizeUrl({ clientId: APP.clientId, redirectUri: 'https://dashboard.example.com/auth/pinterest/callback', state: 's'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://www.pinterest.com/oauth/');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: 'code',
      scope: 'boards:read,boards:write,pins:read,pins:write,user_accounts:read',
      state: 's'.repeat(43),
    });
  });

  it('exchanges the code with the Basic header and asks for a continuous refresh token', async () => {
    const calls = fakeFetch([
      () => json({ access_token: ACCESS, refresh_token: 'pinr-1', expires_in: 2592000, refresh_token_expires_in: 5184000, scope: 'boards:read pins:write' }),
    ]);
    const signIn = await exchangePinterestCode({ app: APP, redirectUri: 'https://x.example.com/cb', code: 'c', nowMs: NOW });
    expect(signIn).toMatchObject({ ok: true, value: { refreshToken: 'pinr-1', refreshExpiresAt: '2027-01-17T09:00:00.000Z', scopes: ['boards:read', 'pins:write'] } });
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe(`Basic ${btoa('1234567:pin-app-words')}`);
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]?.init.body)))).toEqual({
      grant_type: 'authorization_code',
      code: 'c',
      redirect_uri: 'https://x.example.com/cb',
      continuous_refresh: 'true',
    });
  });

  it('keeps the new refresh token a renewal hands back, with its new end', async () => {
    fakeFetch([() => json({ access_token: 'pina-2', refresh_token: 'pinr-2', expires_in: 2592000, refresh_token_expires_in: 5184000 })]);
    expect(await renewPinterestToken(APP, 'pinr-1', NOW)).toMatchObject({ ok: true, value: { accessToken: 'pina-2', refreshToken: 'pinr-2', refreshExpiresAt: '2027-01-17T09:00:00.000Z' } });
  });

  it('reads the account by its id where Pinterest gives one, else by its username', async () => {
    fakeFetch([() => json({ id: '549755813888', username: 'cornershop', business_name: 'Corner Shop', account_type: 'BUSINESS' })]);
    expect(await readPinterestUser(ACCESS)).toEqual({ ok: true, value: { id: '549755813888', name: 'Corner Shop', username: 'cornershop' } });
    fakeFetch([() => json({ username: 'cornershop' })]);
    expect(await readPinterestUser(ACCESS)).toEqual({ ok: true, value: { id: 'cornershop', name: 'cornershop', username: 'cornershop' } });
  });
});

describe('the boards', () => {
  it('are read a page at a time while Pinterest names a next page', async () => {
    const calls = fakeFetch([
      () => json({ items: [{ id: '1', name: 'New in the shop', privacy: 'PUBLIC' }], bookmark: 'b2' }),
      () => json({ items: [{ id: '2', name: 'وصفات' }], bookmark: null }),
    ]);
    expect(await listPinterestBoards(ACCESS)).toEqual({ ok: true, value: [{ id: '1', name: 'New in the shop' }, { id: '2', name: 'وصفات' }] });
    expect(new URL(calls[1]?.url ?? '').searchParams.get('bookmark')).toBe('b2');
  });

  it('says a board stands when Pinterest answers it, asked by its id with the account’s token', async () => {
    const calls = fakeFetch([() => json({ id: '549755885175', name: 'New in', privacy: 'PUBLIC' })]);
    expect(await readPinterestBoard(ACCESS, '549755885175')).toEqual({ ok: true, value: 'here' });
    expect(calls[0]?.url).toBe('https://api.pinterest.com/v5/boards/549755885175');
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe(`Bearer ${ACCESS}`);
  });

  it('says a board is gone when Pinterest cannot find it', async () => {
    fakeFetch([() => json({ code: 40, message: 'Board not found.' }, 404)]);
    expect(await readPinterestBoard(ACCESS, '549755885175')).toEqual({ ok: true, value: 'gone' });
  });

  it('says why a board could not be read otherwise, and asks nothing for an id that is not one', async () => {
    fakeFetch([() => json({ code: 2, message: 'Authentication failed.' }, 401)]);
    expect(await readPinterestBoard(ACCESS, '549755885175')).toMatchObject({ ok: false, error: { kind: 'expired' } });
    const calls = fakeFetch([() => json({})]);
    expect(await readPinterestBoard(ACCESS, '../pins')).toEqual({ ok: true, value: 'gone' });
    expect(calls).toEqual([]);
  });
});

describe('uploadPinterestVideo', () => {
  it('registers the media, then streams the clip into Pinterest’s bucket as a form, its parameters first and the file last, with no token', async () => {
    let received: FormData | null = null;
    const calls = fakeFetch([
      () => json({ media_id: MEDIA, media_type: 'video', upload_url: BUCKET, upload_parameters: { key: 'uploads/1:video:2', policy: 'eyJ=', 'x-amz-signature': 'abc' } }),
      async (call) => {
        received = await new Response(call.init.body as ReadableStream, { headers: new Headers(call.init.headers) }).formData();
        return new Response(null, { status: 204 });
      },
    ]);
    const data = bytes(40);
    expect(await uploadPinterestVideo({ token: ACCESS, clip: clipOf(data) })).toEqual({ ok: true, value: { mediaId: MEDIA } });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ media_type: 'video' });
    expect(calls[1]?.url).toBe(BUCKET);
    expect(new Headers(calls[1]?.init.headers).get('authorization')).toBeNull();
    const form = received as FormData | null;
    expect([...(form?.keys() ?? [])]).toEqual(['key', 'policy', 'x-amz-signature', 'file']);
    expect(new Uint8Array(await ((form?.get('file') as File | null)?.arrayBuffer() ?? new ArrayBuffer(0)))).toEqual(data);
  });

  it('sends nothing to an upload address that is not Pinterest’s own bucket', async () => {
    expect(isPinterestUpload('https://evil.example.com/')).toBe(false);
    expect(isPinterestUpload('http://pinterest-media-upload.s3-accelerate.amazonaws.com/')).toBe(false);
    expect(isPinterestUpload(BUCKET)).toBe(true);
    const calls = fakeFetch([() => json({ media_id: MEDIA, upload_url: 'https://evil.example.com/', upload_parameters: {} })]);
    expect(await uploadPinterestVideo({ token: ACCESS, clip: clipOf(bytes(8)) })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(1);
  });

  it('reads S3’s refusal for the server’s log', async () => {
    fakeFetch([
      () => json({ media_id: MEDIA, upload_url: BUCKET, upload_parameters: { key: 'k' } }),
      () => new Response('<Error><Code>AccessDenied</Code><Message>Invalid according to Policy</Message></Error>', { status: 403 }),
    ]);
    expect(await uploadPinterestVideo({ token: ACCESS, clip: clipOf(bytes(8)) })).toEqual({
      ok: false,
      error: { kind: 'rejected', status: 403, code: null, detail: 'AccessDenied: Invalid according to Policy' },
    });
  });
});

describe('the media and the Pin', () => {
  it('reads the media until it is processed, within the budget, and stops there', async () => {
    const states = ['registered', 'processing', 'succeeded'];
    fakeFetch(states.map((status) => () => json({ media_id: MEDIA, status })));
    const slept: number[] = [];
    const sleep = async (ms: number) => void slept.push(ms);
    expect(await awaitPinterestMedia({ token: ACCESS, mediaId: MEDIA, budgetMs: 60_000, everyMs: 4_000, sleep })).toEqual({ ok: true, value: 'ready' });
    expect(slept).toEqual([4_000, 4_000]);
    fakeFetch([() => json({ media_id: MEDIA, status: 'processing' })]);
    expect(await awaitPinterestMedia({ token: ACCESS, mediaId: MEDIA, budgetMs: 8_000, everyMs: 4_000, sleep })).toEqual({ ok: true, value: 'processing' });
  });

  it('asks about no media id that is not one', async () => {
    const calls = fakeFetch([() => json({ status: 'succeeded' })]);
    expect(await pinterestMediaState({ token: ACCESS, mediaId: '1/../2' })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(0);
  });

  it('makes the Pin on its board with its cover as Base64, and only the words and marks chosen', async () => {
    const calls = fakeFetch([() => json({ id: '987654321098' }, 201)]);
    const fields = { boardId: '549755885175', title: 'Fresh bread', description: 'Every morning #bakery', link: '', altText: '', aiModified: true };
    expect(await createPin({ token: ACCESS, mediaId: MEDIA, cover: JPEG, fields })).toEqual({ ok: true, value: { pinId: '987654321098' } });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      board_id: '549755885175',
      title: 'Fresh bread',
      description: 'Every morning #bakery',
      ai_disclosures: { values: ['AI_MODIFIED'] },
      media_source: { source_type: 'video_id', media_id: MEDIA, cover_image_content_type: 'image/jpeg', cover_image_data: btoa(String.fromCharCode(...JPEG)) },
    });
    expect(pinLink('987654321098')).toBe('https://www.pinterest.com/pin/987654321098/');
  });

  it('sends no Pin whose cover is not an image', async () => {
    const calls = fakeFetch([() => json({ id: '1' })]);
    const fields = { boardId: '1', title: '', description: '', link: '', altText: '', aiModified: false };
    expect(await createPin({ token: ACCESS, mediaId: MEDIA, cover: new Uint8Array([1, 2, 3]), fields })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(0);
  });
});

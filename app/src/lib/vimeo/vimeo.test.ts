import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { VIMEO_ACCEPT, vimeoErrorOf } = await import('./api');
const { exchangeVimeoCode, revokeVimeoToken, vimeoAuthorizeUrl } = await import('./oauth');
const { createVimeoVideo, isVimeoUpload, quotaRefusal, readVimeoRoom, sendVimeoBytes, setVimeoThumbnail, viewsOfPlan, vimeoProgress } = await import('./videos');

/**
 * Vimeo at its boundary (ADR-136), against its own pages (read 2026-11-25): the sign-in by authorization code, its
 * code exchanged with the app's Basic header for a token that lasts while it is used; the token revoked on
 * disconnect; the account's upload quota read before anything is sent; a video created with what was chosen and its
 * bytes sent by tus to Vimeo's own upload address alone, resumed from where Vimeo stopped; and the video asked about
 * until it is available. `fetch` records every request.
 */

const APP = { clientId: 'a1b2c3d4e5f6', clientSecret: 'vimeo-app-words' };
const TOKEN = 'vimeo-access';
const VIDEO = '987654321';
const UPLOAD = 'https://us-files.tus.vimeo.com/files/vimeo-prod-src-tus-us/5f1a2b3c';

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
const tus = (offset: number, status = 204): Response => new Response(null, { status, headers: { 'upload-offset': String(offset), 'tus-resumable': '1.0.0' } });
const heard = (offset: number, length: number): Response => new Response(null, { status: 200, headers: { 'upload-offset': String(offset), 'upload-length': String(length) } });
const bytesOf = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (i * 7) % 251);
const clipOf = (data: Uint8Array) => ({
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < data.length; at += 2) controller.enqueue(data.slice(at, at + 2));
      controller.close();
    },
  }),
  length: data.length,
});
const sentBytes = async (call: Call | undefined): Promise<number[]> => [...new Uint8Array(await new Response(call?.init.body ?? null).arrayBuffer())];
const header = (call: Call | undefined, name: string): string | null => new Headers(call?.init.headers).get(name);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('vimeoErrorOf', () => {
  it('reads an unknown token as expired, too many calls as a limit, a full upload quota as its own refusal', () => {
    expect(vimeoErrorOf(401, JSON.stringify({ error: 'You must provide a valid authenticated access token.', error_code: 8002 }))).toMatchObject({ kind: 'expired' });
    expect(vimeoErrorOf(429, '')).toMatchObject({ kind: 'limit' });
    for (const code of [4101, 4102, 4104]) {
      expect(vimeoErrorOf(403, JSON.stringify({ developer_message: 'Basic users have limited disk space for a given period.', error_code: code }))).toMatchObject({ kind: 'refused', reason: 'quota' });
    }
    expect(vimeoErrorOf(403, JSON.stringify({ error: 'The app may not upload.', error_code: 3200 }))).toMatchObject({ kind: 'permission' });
  });

  it('keeps the parameter Vimeo refused in its words, with its code', () => {
    const body = { error: 'Invalid parameters.', error_code: 2204, invalid_parameters: [{ field: 'privacy.view', error_code: 2230, developer_message: 'Not allowed on this plan.' }] };
    expect(vimeoErrorOf(400, JSON.stringify(body))).toEqual({ kind: 'rejected', status: 400, code: 2204, detail: 'Invalid parameters. (privacy.view: Not allowed on this plan.)' });
  });
});

describe('the sign-in', () => {
  it('opens Vimeo’s dialog by authorization code, with the scopes an upload needs and the state', () => {
    const url = new URL(vimeoAuthorizeUrl({ clientId: APP.clientId, redirectUri: 'https://dashboard.example.com/auth/vimeo/callback', state: 's'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://api.vimeo.com/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: APP.clientId,
      redirect_uri: 'https://dashboard.example.com/auth/vimeo/callback',
      state: 's'.repeat(43),
      scope: 'public private upload edit',
    });
  });

  it('exchanges the code with the Basic header and the API version, and reads the account from the answer', async () => {
    const calls = fakeFetch([
      () =>
        json({
          access_token: TOKEN,
          token_type: 'bearer',
          scope: 'public private upload edit',
          user: { uri: '/users/1234567', name: 'Corner Shop', link: 'https://vimeo.com/cornershop' },
        }),
    ]);
    const signIn = await exchangeVimeoCode({ app: APP, redirectUri: 'https://x.example.com/cb', code: 'c0de' });
    expect(signIn).toEqual({ ok: true, value: { token: TOKEN, scopes: ['public', 'private', 'upload', 'edit'], user: { id: '1234567', name: 'Corner Shop' } } });
    expect(calls[0]?.url).toBe('https://api.vimeo.com/oauth/access_token');
    expect(calls[0]?.init.method).toBe('POST');
    expect(header(calls[0], 'authorization')).toBe(`Basic ${btoa(`${APP.clientId}:${APP.clientSecret}`)}`);
    expect(header(calls[0], 'accept')).toBe(VIMEO_ACCEPT);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ grant_type: 'authorization_code', code: 'c0de', redirect_uri: 'https://x.example.com/cb' });
  });

  it('revokes the token it is sent with, and nothing else', async () => {
    const calls = fakeFetch([() => new Response(null, { status: 204 })]);
    expect(await revokeVimeoToken(TOKEN)).toEqual({ ok: true, value: undefined });
    expect(calls[0]?.url).toBe('https://api.vimeo.com/tokens');
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(header(calls[0], 'authorization')).toBe(`Bearer ${TOKEN}`);
  });
});

describe('the account’s room', () => {
  const answer = {
    upload_quota: {
      space: { free: 10_000, max: 10_000, used: 0, showing: 'periodic', unit: 'video_size' },
      periodic: { free: 600, max: 500_000_000, period: 'week', unit: 'video_size' },
      lifetime: { free: null, max: null, unit: null },
    },
    membership: { display: 'Starter', type: 'starter' },
  };

  it('is read on the account itself, its quota and its plan in one call', async () => {
    const calls = fakeFetch([() => json(answer)]);
    expect(await readVimeoRoom(TOKEN)).toEqual({
      ok: true,
      value: {
        quota: { space: { free: 10_000, unit: 'video_size' }, periodic: { free: 600, unit: 'video_size' }, lifetime: { free: null, unit: null } },
        views: ['anybody', 'unlisted', 'nobody'],
      },
    });
    expect(new URL(calls[0]?.url ?? '').pathname).toBe('/me');
    expect(new URL(calls[0]?.url ?? '').searchParams.get('fields')).toBe('upload_quota,membership.type');
  });

  it('offers a free plan no unlisted video, since Unlisted is for paid plans', async () => {
    fakeFetch([() => json({ ...answer, membership: { display: 'Free', type: 'free' } })]);
    const read = await readVimeoRoom(TOKEN);
    expect(read.ok && read.value.views).toEqual(['anybody', 'nobody']);
    // `basic` was the free plan's name before `free`
    expect(viewsOfPlan('basic')).toEqual(['anybody', 'nobody']);
    expect(viewsOfPlan('plus')).toEqual(['anybody', 'unlisted', 'nobody']);
    // a plan Vimeo did not name: Vimeo itself has the last word on what it takes
    expect(viewsOfPlan(null)).toEqual(['anybody', 'unlisted', 'nobody']);
  });

  it('refuses a clip larger than the bytes left in any of its limits, and not one within them all', () => {
    const left = (space: number | null, periodic: number | null, lifetime: number | null, unit = 'video_size') => ({
      space: { free: space, unit },
      periodic: { free: periodic, unit },
      lifetime: { free: lifetime, unit },
    });
    expect(quotaRefusal(left(10_000, 600, null), 500)).toBeNull();
    expect(quotaRefusal(left(10_000, 400, null), 500)).toBe('quota');
    expect(quotaRefusal(left(300, null, null), 500)).toBe('quota');
    expect(quotaRefusal(left(null, null, null), 500)).toBeNull();
    // a quota counted in videos: one more is enough room for any clip
    expect(quotaRefusal(left(1, 3, null, 'video_count'), 900_000_000)).toBeNull();
    expect(quotaRefusal(left(0, 3, null, 'video_count'), 1)).toBe('quota');
  });
});

describe('createVimeoVideo', () => {
  const fields = { name: 'Fresh bread', description: 'Out of the oven at 7.', view: 'unlisted', comments: 'nobody', license: 'by-nc' } as const;

  it('creates the video with what was chosen and asks for a tus upload of the clip’s size', async () => {
    const calls = fakeFetch([() => json({ uri: `/videos/${VIDEO}`, link: `https://vimeo.com/${VIDEO}`, upload: { approach: 'tus', upload_link: UPLOAD, size: 5 } })]);
    expect(await createVimeoVideo({ token: TOKEN, fields, size: 5 })).toEqual({ ok: true, value: { videoId: VIDEO, uploadLink: UPLOAD, link: `https://vimeo.com/${VIDEO}` } });
    expect(calls[0]?.url).toBe('https://api.vimeo.com/me/videos');
    expect(header(calls[0], 'authorization')).toBe(`Bearer ${TOKEN}`);
    expect(header(calls[0], 'accept')).toBe(VIMEO_ACCEPT);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      upload: { approach: 'tus', size: 5 },
      name: 'Fresh bread',
      description: 'Out of the oven at 7.',
      privacy: { view: 'unlisted', comments: 'nobody' },
      license: 'by-nc',
    });
  });

  it('sends no licence when none was chosen', async () => {
    const calls = fakeFetch([() => json({ uri: `/videos/${VIDEO}`, link: `https://vimeo.com/${VIDEO}`, upload: { approach: 'tus', upload_link: UPLOAD } })]);
    await createVimeoVideo({ token: TOKEN, fields: { ...fields, license: null }, size: 5 });
    expect(JSON.parse(String(calls[0]?.init.body))).not.toHaveProperty('license');
  });

  it('refuses an answer that is not a tus upload, or whose upload address is not Vimeo’s', async () => {
    fakeFetch([() => json({ uri: `/videos/${VIDEO}`, link: `https://vimeo.com/${VIDEO}`, upload: { approach: 'post', upload_link: UPLOAD } })]);
    expect(await createVimeoVideo({ token: TOKEN, fields, size: 5 })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    fakeFetch([() => json({ uri: `/videos/${VIDEO}`, link: `https://vimeo.com/${VIDEO}`, upload: { approach: 'tus', upload_link: 'https://files.example.com/upload' } })]);
    expect(await createVimeoVideo({ token: TOKEN, fields, size: 5 })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('knows Vimeo’s own upload addresses from any other', () => {
    expect(isVimeoUpload(UPLOAD)).toBe(true);
    expect(isVimeoUpload('https://vimeo.com/upload/x')).toBe(true);
    expect(isVimeoUpload('http://us-files.tus.vimeo.com/files/x')).toBe(false);
    expect(isVimeoUpload('https://vimeo.com.example.com/files/x')).toBe(false);
    expect(isVimeoUpload('https://evilvimeo.com/files/x')).toBe(false);
    expect(isVimeoUpload(null)).toBe(false);
  });
});

describe('sendVimeoBytes', () => {
  const data = bytesOf(5);

  it('sends the whole clip in one PATCH by tus, from byte 0, to the upload address alone and with no token', async () => {
    const calls = fakeFetch([() => tus(5)]);
    expect(await sendVimeoBytes({ uploadLink: UPLOAD, first: clipOf(data), reopen: async () => null })).toEqual({ ok: true, value: undefined });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(UPLOAD);
    expect(calls[0]?.init.method).toBe('PATCH');
    expect(header(calls[0], 'tus-resumable')).toBe('1.0.0');
    expect(header(calls[0], 'upload-offset')).toBe('0');
    expect(header(calls[0], 'content-type')).toBe('application/offset+octet-stream');
    expect(header(calls[0], 'authorization')).toBeNull();
    expect(await sentBytes(calls[0])).toEqual([...data]);
  });

  it('asks where Vimeo stopped when the clip did not all arrive, and sends the rest from there', async () => {
    const calls = fakeFetch([() => tus(3), () => heard(3, 5), () => tus(5)]);
    const sent = await sendVimeoBytes({ uploadLink: UPLOAD, first: clipOf(data), reopen: async () => clipOf(data) });
    expect(sent).toEqual({ ok: true, value: undefined });
    expect(calls.map((call) => call.init.method)).toEqual(['PATCH', 'HEAD', 'PATCH']);
    expect(header(calls[1], 'tus-resumable')).toBe('1.0.0');
    expect(header(calls[2], 'upload-offset')).toBe('3');
    expect(await sentBytes(calls[2])).toEqual([...data.slice(3)]);
  });

  it('resumes after the network dropped a send', async () => {
    const calls = fakeFetch([
      () => {
        throw new TypeError('network connection was lost');
      },
      () => heard(2, 5),
      () => tus(5),
    ]);
    expect(await sendVimeoBytes({ uploadLink: UPLOAD, first: clipOf(data), reopen: async () => clipOf(data) })).toEqual({ ok: true, value: undefined });
    expect(header(calls[2], 'upload-offset')).toBe('2');
  });

  it('gives up after three sends that did not finish, and when the clip cannot be opened again', async () => {
    fakeFetch([() => tus(1), () => heard(1, 5), () => tus(2), () => heard(2, 5), () => tus(3), () => heard(3, 5)]);
    expect(await sendVimeoBytes({ uploadLink: UPLOAD, first: clipOf(data), reopen: async () => clipOf(data) })).toMatchObject({ ok: false, error: { kind: 'unreachable' } });
    fakeFetch([() => tus(1), () => heard(1, 5)]);
    expect(await sendVimeoBytes({ uploadLink: UPLOAD, first: clipOf(data), reopen: async () => null })).toMatchObject({ ok: false, error: { kind: 'unreachable' } });
  });
});

describe('setVimeoThumbnail', () => {
  it('makes the frame at the moment, in whole seconds, the video’s active thumbnail', async () => {
    const calls = fakeFetch([() => json({ uri: `/videos/${VIDEO}/pictures/1234`, active: true }, 201)]);
    expect(await setVimeoThumbnail(TOKEN, VIDEO, 12_400)).toEqual({ ok: true, value: null });
    expect(calls[0]?.url).toBe(`https://api.vimeo.com/videos/${VIDEO}/pictures`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ time: 12, active: true });
    expect(header(calls[0], 'authorization')).toBe(`Bearer ${TOKEN}`);
    expect(header(calls[0], 'accept')).toBe(VIMEO_ACCEPT);
  });

  it('says why Vimeo refused it, and asks nothing for an id that is not Vimeo’s', async () => {
    fakeFetch([() => json({ error: 'You do not have permission to do this.', error_code: 3200 }, 403)]);
    expect(await setVimeoThumbnail(TOKEN, VIDEO, 0)).toMatchObject({ ok: false });
    const calls = fakeFetch([() => json({}, 201)]);
    expect(await setVimeoThumbnail(TOKEN, '../me', 0)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toEqual([]);
  });
});

describe('vimeoProgress', () => {
  const video = (status: string) => json({ uri: `/videos/${VIDEO}`, link: `https://vimeo.com/${VIDEO}`, status, upload: { status: 'complete' }, transcode: { status: 'in_progress' } });

  it('asks for the video’s status alone, with the API version', async () => {
    const calls = fakeFetch([() => video('transcoding')]);
    expect(await vimeoProgress(TOKEN, VIDEO)).toEqual({ ok: true, value: { state: 'processing', link: `https://vimeo.com/${VIDEO}`, reason: null } });
    expect(new URL(calls[0]?.url ?? '').pathname).toBe(`/videos/${VIDEO}`);
    expect(new URL(calls[0]?.url ?? '').searchParams.get('fields')).toBe('uri,link,status,upload.status,transcode.status');
    expect(header(calls[0], 'accept')).toBe(VIMEO_ACCEPT);
  });

  it('reads an available video as published, an error as failed with its status, a full quota as failed for the quota', async () => {
    fakeFetch([() => video('available')]);
    expect(await vimeoProgress(TOKEN, VIDEO)).toMatchObject({ ok: true, value: { state: 'published', link: `https://vimeo.com/${VIDEO}` } });
    fakeFetch([() => video('transcoding_error')]);
    expect(await vimeoProgress(TOKEN, VIDEO)).toMatchObject({ ok: true, value: { state: 'failed', reason: 'transcoding_error' } });
    fakeFetch([() => video('quota_exceeded')]);
    expect(await vimeoProgress(TOKEN, VIDEO)).toMatchObject({ ok: true, value: { state: 'quota', reason: 'quota_exceeded' } });
  });
});

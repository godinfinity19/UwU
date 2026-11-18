import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { snapErrorOf, snapPath } = await import('./api');
const { exchangeSnapCode, readSnapProfile, snapAuthorizeUrl } = await import('./oauth');
const { encryptedLength, encryptedParts, postSpotlight, postStory, snapPartSizes, spotlightState, uploadSnapMedia } = await import('./posting');

/**
 * Snapchat at its boundary (ADR-119), against Snap's own pages (read 2026-11-18): the clip is encrypted with
 * AES-256-CBC as one file even when it is sent in parts; a part's address is used only on Snap's own business host;
 * Snap's refusals read as the shared kinds, an error inside a 200 among them; a Spotlight's review reads as
 * submitted, live or rejected; and the signed-in person's profile is read from either envelope. `fetch` is a fake
 * that records every request.
 */

const APP = { clientId: 'snap-client', clientSecret: 'snap-app-key' };
const NOW = Date.parse('2026-11-18T09:00:00.000Z');
const PROFILE = 'b2f4c1d8-1e0a-4f6b-9c3d-7a5e2f1b0c9d';
const ACCESS = 'snap-access';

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
const ok = (extra: Record<string, unknown> = {}): Response => json({ request_id: 'r-1', request_status: 'SUCCESS', ...extra });

const bytes = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (i * 37 + 11) % 256);

/** A clip's stream handed out in uneven pieces, as an engine's stream would be. */
const clipOf = (data: Uint8Array) => ({
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < data.length; at += 7) controller.enqueue(data.slice(at, at + 7));
      controller.close();
    },
  }),
  length: data.length,
});

const joined = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the clip encrypted in parts', () => {
  const key = async () => crypto.subtle.importKey('raw', bytes(32), { name: 'AES-CBC' }, false, ['encrypt']);
  const iv = bytes(16).reverse();

  it('is byte for byte the whole file encrypted at once, whatever its length against the part size', async () => {
    for (const length of [5, 16, 31, 32, 64, 100, 128, 129]) {
      const data = bytes(length);
      const sizes = snapPartSizes(length, 32);
      if (!sizes) throw new Error('no plan');
      const parts: Uint8Array[] = [];
      for await (const part of encryptedParts(clipOf(data), await key(), iv, sizes)) parts.push(part);
      const whole = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, await key(), data));
      expect(joined(parts), `length ${length}`).toEqual(whole);
      expect(joined(parts).length).toBe(encryptedLength(length));
    }
  });

  it('cuts a file in 16 MiB parts, at most 35, and only at whole blocks', () => {
    expect(snapPartSizes(20 * 1024 * 1024)).toEqual([16 * 1024 * 1024, 4 * 1024 * 1024]);
    expect(snapPartSizes(35 * 16 * 1024 * 1024)?.length).toBe(35);
    expect(snapPartSizes(35 * 16 * 1024 * 1024 + 1)).toBeNull();
    expect(snapPartSizes(100, 30)).toBeNull();
    expect(snapPartSizes(0)).toBeNull();
  });
});

describe('snapPath', () => {
  it('takes a path on Snap’s business host and nothing that could send a token elsewhere', () => {
    expect(snapPath('/us/v1/public_profiles/p/media/m/multipart-upload-v2?part=add')).toBe(
      'https://businessapi.snapchat.com/us/v1/public_profiles/p/media/m/multipart-upload-v2?part=add',
    );
    expect(snapPath('/v1/public_profiles/p/media/m/multipart-upload-v2')).toBe('https://businessapi.snapchat.com/v1/public_profiles/p/media/m/multipart-upload-v2');
    expect(snapPath('/v1/x?next=https://evil.example.com')).toBeNull();
    expect(snapPath('https://evil.example.com/x')).toBeNull();
    expect(snapPath('//evil.example.com/x')).toBeNull();
    expect(snapPath('/v1/../../x')).toBeNull();
  });
});

describe('snapErrorOf', () => {
  it('reads an ended sign-in as expired, a refused profile as a permission, too many calls as a limit', () => {
    expect(snapErrorOf(401, '{}')).toMatchObject({ kind: 'expired' });
    expect(snapErrorOf(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid refresh token' }))).toMatchObject({ kind: 'expired' });
    expect(snapErrorOf(403, JSON.stringify({ request_status: 'ERROR', error_code: 'AUTHORIZATION_PERMISSION_DENIED' }))).toMatchObject({ kind: 'permission' });
    expect(snapErrorOf(429, '')).toMatchObject({ kind: 'limit' });
    expect(snapErrorOf(400, JSON.stringify({ request_status: 'ERROR', error_code: 'MEDIA_EXPIRED', debug_message: 'expired' }))).toEqual({
      kind: 'rejected',
      status: 400,
      code: null,
      detail: 'MEDIA_EXPIRED: expired',
    });
  });
});

describe('the sign-in', () => {
  it('opens Snap’s dialog with the profile scope and the state', () => {
    const url = new URL(snapAuthorizeUrl({ clientId: APP.clientId, redirectUri: 'https://dashboard.example.com/auth/snapchat/callback', state: 's'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://accounts.snapchat.com/login/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: 'code', scope: 'snapchat-profile-api', state: 's'.repeat(43) });
  });

  it('refuses a sign-in that gave no refresh token, and keeps one that did with its scopes', async () => {
    fakeFetch([() => json({ access_token: ACCESS, expires_in: 3600 })]);
    expect(await exchangeSnapCode({ app: APP, redirectUri: 'https://x.example.com/cb', code: 'c', nowMs: NOW })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    const calls = fakeFetch([() => json({ access_token: ACCESS, expires_in: 3600, refresh_token: 'snap-refresh', scope: 'snapchat-profile-api' })]);
    const signIn = await exchangeSnapCode({ app: APP, redirectUri: 'https://x.example.com/cb', code: 'c', nowMs: NOW });
    expect(signIn).toMatchObject({ ok: true, value: { accessExpiresAt: '2026-11-18T10:00:00.000Z', scopes: ['snapchat-profile-api'] } });
    expect(String(calls[0]?.init.body)).toContain('grant_type=authorization_code');
  });

  it('reads the signed-in profile from either of Snap’s envelopes', async () => {
    const profile = { id: PROFILE, display_name: 'Corner Shop', snap_user_name: 'cornershop' };
    fakeFetch([() => ok({ public_profiles: [{ sub_request_status: 'SUCCESS', public_profile: profile }] })]);
    expect(await readSnapProfile(ACCESS)).toEqual({ ok: true, value: { id: PROFILE, name: 'Corner Shop', username: 'cornershop' } });
    fakeFetch([() => ok({ public_profile: profile })]);
    expect(await readSnapProfile(ACCESS)).toMatchObject({ ok: true, value: { id: PROFILE } });
  });

  it('keeps no profile whose id could not go into an address as it is', async () => {
    fakeFetch([() => ok({ public_profile: { id: '../me', display_name: 'Corner Shop' } })]);
    expect(await readSnapProfile(ACCESS)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });
});

describe('uploadSnapMedia', () => {
  it('creates the media with a key and IV, sends the encrypted parts in order to Snap’s own path, then finishes', async () => {
    const calls = fakeFetch([
      () => ok({ media_id: 'media-1', add_path: '/v1/public_profiles/p/media/media-1/multipart-upload-v2', finalize_path: '/v1/public_profiles/p/media/media-1/multipart-upload-v2' }),
      () => ok(),
    ]);
    const data = bytes(40);
    expect(await uploadSnapMedia({ token: ACCESS, profileId: PROFILE, clip: clipOf(data), name: 'clip-1.mp4' })).toEqual({ ok: true, value: { mediaId: 'media-1' } });
    const created = JSON.parse(String(calls[0]?.init.body)) as Record<string, string>;
    expect(created).toMatchObject({ type: 'VIDEO', name: 'clip-1.mp4' });
    expect(atob(created.key ?? '').length).toBe(32);
    expect(atob(created.iv ?? '').length).toBe(16);
    const forms = calls.slice(1).map((call) => call.init.body as FormData);
    expect(forms.map((form) => form.get('action'))).toEqual(['ADD', 'FINALIZE']);
    expect(forms[0]?.get('part_number')).toBe('1');
    expect(((forms[0]?.get('file') as Blob | null)?.size ?? 0)).toBe(encryptedLength(40));
    expect(calls.every((call) => new Headers(call.init.headers).get('authorization') === `Bearer ${ACCESS}`)).toBe(true);
  });

  it('sends nothing to an upload path that is not on Snap’s business host', async () => {
    const calls = fakeFetch([() => ok({ media_id: 'media-1', add_path: 'https://evil.example.com/upload', finalize_path: '/v1/x' })]);
    expect(await uploadSnapMedia({ token: ACCESS, profileId: PROFILE, clip: clipOf(bytes(40)), name: 'clip-1.mp4' })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(1);
  });

  it('reads Snap’s error inside a 200 as the refusal it is', async () => {
    fakeFetch([() => json({ request_status: 'ERROR', error_code: 'AUTHORIZATION_PERMISSION_DENIED' })]);
    expect(await uploadSnapMedia({ token: ACCESS, profileId: PROFILE, clip: clipOf(bytes(40)), name: 'clip-1.mp4' })).toMatchObject({ ok: false, error: { kind: 'permission' } });
  });
});

describe('a Spotlight', () => {
  it('is posted with its words, their language and a link, and answers its id', async () => {
    const calls = fakeFetch([() => ok({ spotlight_id: 'W7_EDlXWTBiXAEEniNoMPwAAYZmJ2cHZmeGd6AYKzgDcrAYKzgDaiAAAAAA' })]);
    const posted = await postSpotlight({ token: ACCESS, profileId: PROFILE, mediaId: 'media-1', description: 'Fresh bread #bakery', locale: 'en_US', link: 'https://shop.example.com' });
    expect(posted).toEqual({ ok: true, value: { spotlightId: 'W7_EDlXWTBiXAEEniNoMPwAAYZmJ2cHZmeGd6AYKzgDcrAYKzgDaiAAAAAA' } });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ media_id: 'media-1', description: 'Fresh bread #bakery', locale: 'en_US', link: 'https://shop.example.com' });
  });

  it('sends nothing for a profile or a Spotlight id that is not one Snap hands out', async () => {
    const calls = fakeFetch([() => ok({ spotlight_id: 'S1' })]);
    const bad = 'p/../../v1/elsewhere';
    expect(await postSpotlight({ token: ACCESS, profileId: bad, mediaId: 'media-1', description: 'x', locale: 'en_US', link: null })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(await postStory({ token: ACCESS, profileId: bad, mediaId: 'media-1', days: 1, link: null })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(await spotlightState({ token: ACCESS, profileId: PROFILE, spotlightId: 'S1?x=1' })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(0);
  });

  it('posts a Story for the days chosen, as Snap names them', async () => {
    const calls = fakeFetch([() => ok()]);
    expect(await postStory({ token: ACCESS, profileId: PROFILE, mediaId: 'media-1', days: 7, link: null })).toEqual({ ok: true, value: undefined });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ media_id: 'media-1', customized_ttl: { ttl: 'ONE_WEEK' } });
  });

  it('reads Snap’s review as submitted, live or rejected', async () => {
    const one = (status: string) => () => ok({ spotlights: [{ sub_request_status: 'SUCCESS', spotlight: { id: 'S1', status } }] });
    for (const [status, state] of [['SUBMITTED', 'submitted'], ['LIVE', 'live'], ['REJECTED', 'rejected']] as const) {
      fakeFetch([one(status)]);
      expect(await spotlightState({ token: ACCESS, profileId: PROFILE, spotlightId: 'S1' })).toEqual({ ok: true, value: state });
    }
  });
});

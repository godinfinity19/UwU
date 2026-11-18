import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { tiktokCodeError, tiktokErrorOf } = await import('./api');
const { tiktokAuthorizeUrl, exchangeTikTokCode, renewTikTokToken, readTikTokUser } = await import('./oauth');
const { readTikTokCreator, tiktokStateOf, tiktokLink } = await import('./posting');

/**
 * TikTok at its boundary (ADR-118), against its own pages (read 2026-11-18): the dialog asks for the two scopes;
 * a refusal reads as the shared kinds whether it came with HTTP 200 or not; a renewal replaces the refresh token;
 * the creator's settings keep only the privacy levels TikTok names; a post's status reads as processing, published
 * or failed. `fetch` is a fake that records every request.
 */

const APP = { clientKey: 'client-key', clientSecret: 'client-words' };
const NOW = Date.parse('2026-11-18T09:00:00.000Z');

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

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ok = { code: 'ok', message: '', log_id: '2026111809000000' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('tiktokAuthorizeUrl', () => {
  it('opens TikTok’s dialog with both scopes, comma-separated, and the state', () => {
    const url = new URL(tiktokAuthorizeUrl({ clientKey: APP.clientKey, redirectUri: 'https://dashboard.example.com/auth/tiktok/callback', state: 's'.repeat(43) }));
    expect(url.origin + url.pathname).toBe('https://www.tiktok.com/v2/auth/authorize/');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_key: 'client-key', scope: 'user.info.basic,video.publish', response_type: 'code', state: 's'.repeat(43) });
  });
});

describe('TikTok’s refusals', () => {
  it('read as the shared kinds, with words of their own for the three that need them', () => {
    expect(tiktokCodeError('access_token_invalid', 'expired', 401)).toMatchObject({ kind: 'expired' });
    expect(tiktokCodeError('scope_not_authorized', '', 401)).toMatchObject({ kind: 'permission' });
    expect(tiktokCodeError('spam_risk_too_many_posts', '', 200)).toMatchObject({ kind: 'limit' });
    expect(tiktokCodeError('unaudited_client_can_only_post_to_private_accounts', '', 403)).toMatchObject({ kind: 'refused', reason: 'private-only' });
    expect(tiktokCodeError('privacy_level_option_mismatch', '', 403)).toMatchObject({ kind: 'refused', reason: 'privacy-mismatch' });
    expect(tiktokCodeError('spam_risk_user_banned_from_posting', '', 200)).toMatchObject({ kind: 'refused', reason: 'banned' });
    expect(tiktokCodeError('invalid_param', 'bad', 400)).toEqual({ kind: 'rejected', status: 400, code: null, detail: 'invalid_param: bad' });
  });

  it('read an OAuth error body and a bare 429', () => {
    expect(tiktokErrorOf(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Refresh token is invalid', log_id: 'x' }))).toMatchObject({ kind: 'expired' });
    expect(tiktokErrorOf(429, 'Too many requests')).toMatchObject({ kind: 'limit' });
  });
});

describe('the token endpoint', () => {
  it('exchanges a code as a form, and keeps both tokens with their ends', async () => {
    const calls = fakeFetch([
      () => json({ access_token: 'act.1', expires_in: 7200, refresh_token: 'rft.1', refresh_expires_in: 15_552_000, open_id: '723f24d7-e717-40f8-a2b6-cb8464cd23b4', scope: 'user.info.basic,video.publish', token_type: 'Bearer' }),
    ]);
    const signIn = await exchangeTikTokCode({ app: APP, redirectUri: 'https://dashboard.example.com/auth/tiktok/callback', code: 'code-1', nowMs: NOW });
    expect(signIn).toEqual({
      ok: true,
      value: {
        accessToken: 'act.1',
        accessExpiresAt: '2026-11-18T11:00:00.000Z',
        refreshToken: 'rft.1',
        refreshExpiresAt: '2027-05-17T09:00:00.000Z',
        openId: '723f24d7-e717-40f8-a2b6-cb8464cd23b4',
        scopes: ['user.info.basic', 'video.publish'],
      },
    });
    expect(calls[0]?.url).toBe('https://open.tiktokapis.com/v2/oauth/token/');
    expect((calls[0]?.init.headers as Record<string, string>)['content-type']).toBe('application/x-www-form-urlencoded');
    expect(new URLSearchParams(String(calls[0]?.init.body)).get('grant_type')).toBe('authorization_code');
  });

  it('reads an error answered with HTTP 200 as a refusal, not as tokens', async () => {
    fakeFetch([() => json({ error: 'invalid_request', error_description: 'Code expired', log_id: 'x' })]);
    expect(await exchangeTikTokCode({ app: APP, redirectUri: 'https://x.example/cb', code: 'c', nowMs: NOW })).toMatchObject({ ok: false, error: { kind: 'rejected' } });
  });

  it('renews with a new refresh token, since TikTok ends the one it was sent', async () => {
    fakeFetch([() => json({ access_token: 'act.2', expires_in: 7200, refresh_token: 'rft.2', refresh_expires_in: 15_552_000, open_id: 'o-1' })]);
    expect(await renewTikTokToken(APP, 'rft.1', NOW)).toEqual({
      ok: true,
      value: { accessToken: 'act.2', accessExpiresAt: '2026-11-18T11:00:00.000Z', refreshToken: 'rft.2', refreshExpiresAt: '2027-05-17T09:00:00.000Z' },
    });
  });
});

describe('the account and its settings', () => {
  it('names the account by its display name', async () => {
    fakeFetch([() => json({ data: { user: { open_id: 'o-1', display_name: 'Corner Shop' } }, error: ok })]);
    expect(await readTikTokUser('act.1')).toEqual({ ok: true, value: { openId: 'o-1', name: 'Corner Shop' } });
  });

  it('keeps only the privacy levels TikTok names, and reads a 200 that carries an error as one', async () => {
    fakeFetch([
      () => json({ data: { creator_nickname: 'Corner Shop', creator_username: 'cornershop', privacy_level_options: ['SELF_ONLY', 'MYSTERY', 'MUTUAL_FOLLOW_FRIENDS'], comment_disabled: false, duet_disabled: true, stitch_disabled: true, max_video_post_duration_sec: 600 }, error: ok }),
      () => json({ data: {}, error: { code: 'spam_risk_too_many_posts', message: 'Daily cap', log_id: 'x' } }),
    ]);
    expect(await readTikTokCreator('act.1')).toEqual({
      ok: true,
      value: { nickname: 'Corner Shop', username: 'cornershop', privacyOptions: ['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS'], commentDisabled: false, duetDisabled: true, stitchDisabled: true, maxSeconds: 600 },
    });
    expect(await readTikTokCreator('act.1')).toMatchObject({ ok: false, error: { kind: 'limit' } });
  });
});

describe('a post’s status', () => {
  it('reads processing, published with its id kept as text, and failed with TikTok’s reason', () => {
    expect(tiktokStateOf({ status: 'PROCESSING_UPLOAD' })).toEqual({ state: 'processing', postId: null, reason: null });
    expect(tiktokStateOf({ status: 'PUBLISH_COMPLETE', publicaly_available_post_id: ['7445612345678901234'] })).toEqual({ state: 'published', postId: '7445612345678901234', reason: null });
    // a number past 2^53 has lost digits by the time it is parsed: it is no id
    expect(tiktokStateOf({ status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [7445612345678901000] })).toEqual({ state: 'published', postId: null, reason: null });
    expect(tiktokStateOf({ status: 'FAILED', fail_reason: 'file_format_check_failed' })).toEqual({ state: 'failed', postId: null, reason: 'file_format_check_failed' });
  });

  it('builds a link only from a real name and a real id', () => {
    expect(tiktokLink('cornershop', '7445612345678901234')).toBe('https://www.tiktok.com/@cornershop/video/7445612345678901234');
    expect(tiktokLink(null, '7445612345678901234')).toBeNull();
    expect(tiktokLink('corner/shop', '1')).toBeNull();
  });
});

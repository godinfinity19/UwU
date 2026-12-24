import { afterEach, describe, expect, it, vi } from 'vitest';

import { judgeOwnership, type Ownership } from './ownership';

vi.mock('server-only', () => ({}));

const { readOwnedVideo } = await import('./owned-video');

/**
 * One video as its owner's sign-in reads it (ADR-173): `videos.list` with the owner-only `fileDetails` part, as the
 * Data API's videos resource reads (2026-12-20: "This data can only be retrieved by the video owner"; `fileSize` and
 * `durationMs` are strings), and the public `contentDetails.duration`, which stands in for a length the file details
 * do not carry. `fetch` is a fake that records every request.
 */

type Call = { url: string; init: RequestInit };

function fakeFetch(answer: (call: Call) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    return answer(call);
  });
  return calls;
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const CHANNEL = 'UC' + 'a'.repeat(22);
const VIDEO = 'dQw4w9WgXcQ';
const TOKEN = 'ya29.token';

const item = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: VIDEO,
  snippet: { channelId: CHANNEL, channelTitle: 'The shop', title: 'Episode 12', publishedAt: '2026-12-01T10:00:00Z', liveBroadcastContent: 'none' },
  status: { privacyStatus: 'public', uploadStatus: 'processed' },
  fileDetails: { fileName: 'episode-12.mp4', fileSize: '734003200', durationMs: '1812345' },
  contentDetails: { duration: 'PT30M12S' },
  ...overrides,
});

/** The verdict on what the adapter read of one video, for the channel it is on. */
async function judged(overrides: Record<string, unknown>): Promise<Ownership> {
  fakeFetch(() => json({ items: [item(overrides)] }));
  const answer = await readOwnedVideo(TOKEN, VIDEO);
  if (!answer.ok) throw new Error('the read failed');
  return judgeOwnership(CHANNEL, answer.value);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readOwnedVideo', () => {
  it('asks for the one video with its file details, the token in a header and never in the address', async () => {
    const calls = fakeFetch(() => json({ items: [item()] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/videos');
    expect(url.searchParams.get('id')).toBe(VIDEO);
    // the parts the check reads and no more
    expect(url.searchParams.get('part')?.split(',').sort()).toEqual(['contentDetails', 'fileDetails', 'snippet', 'status']);
    expect(calls[0]!.url).not.toContain(TOKEN);
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(answer).toEqual({
      ok: true,
      value: {
        videoId: VIDEO,
        channelId: CHANNEL,
        channelTitle: 'The shop',
        title: 'Episode 12',
        live: 'none',
        privacy: 'public',
        publishedAt: '2026-12-01T10:00:00.000Z',
        file: { name: 'episode-12.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
        contentDurationMs: 1_812_000,
      },
    });
  });

  /** The snippet of a video titled `title`; `undefined` is an answer that carries none. */
  const titled = (title: string | undefined): Record<string, unknown> =>
    item({ snippet: { channelId: CHANNEL, title, publishedAt: '2026-12-01T10:00:00Z', liveBroadcastContent: 'none' } });

  it.each([
    ['Episode 12: the shop', 'Episode 12: the shop'],
    ['Episode 12\nand a second line', 'Episode 12'],
    ['x'.repeat(300), 'x'.repeat(200)],
  ])('takes the title from the same answer, one line of at most 200 characters (%#)', async (written, kept) => {
    const calls = fakeFetch(() => json({ items: [titled(written)] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok && answer.value?.title).toBe(kept);
    expect(calls).toHaveLength(1);
  });

  it('reads an answer that names no channel as one without a name, and does not refuse it', async () => {
    fakeFetch(() => json({ items: [titled('Episode 12')] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok && answer.value).toMatchObject({ title: 'Episode 12', channelTitle: null });
  });

  it.each([
    ['no title', undefined],
    ['a title longer than any YouTube takes', 'x'.repeat(401)],
  ])('refuses an answer with %s: a file is matched by it', async (_name, title) => {
    fakeFetch(() => json({ items: [titled(title)] }));
    expect(await readOwnedVideo(TOKEN, VIDEO)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  // Production, read 2026-12-23: a stored owner record held this size and no length, for a video listed at 2777 s.
  const NO_PRECISE_LENGTH = { fileName: 'talk.mp4', fileSize: '557527145' };

  it('holds the file to the listed length when the owner details carry a size and no length (the measured 2777 s)', async () => {
    const verdict = await judged({ fileDetails: NO_PRECISE_LENGTH, contentDetails: { duration: 'PT46M17S' } });
    expect(verdict).toMatchObject({ ok: true, record: { fileSizeBytes: 557_527_145, durationMs: 2_777_000, durationSource: 'contentDetails' } });
  });

  it.each([
    ['PT46M16S', 2_776_000],
    ['PT46M18S', 2_778_000],
  ])('converts the neighbouring listed length %s as written, without rounding toward another', async (duration, durationMs) => {
    const verdict = await judged({ fileDetails: NO_PRECISE_LENGTH, contentDetails: { duration } });
    expect(verdict).toMatchObject({ ok: true, record: { durationMs, durationSource: 'contentDetails' } });
  });

  it.each([
    ['no contentDetails', undefined],
    ['no duration', {}],
    ['P0D', { duration: 'P0D' }],
    ['PT0S', { duration: 'PT0S' }],
    ['words', { duration: '5 minutes' }],
    ['an empty time', { duration: 'PT' }],
    ['weeks, which the parser does not take', { duration: 'P1W' }],
    ['more milliseconds than a safe integer', { duration: 'PT99999999999999999S' }],
  ])('reads no listed length from %s', async (_name, contentDetails) => {
    fakeFetch(() => json({ items: [item({ contentDetails })] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok && answer.value?.contentDurationMs).toBeNull();
  });

  it('reads a size and a length of "0" as none', async () => {
    fakeFetch(() => json({ items: [item({ fileDetails: { fileName: 'a.mp4', fileSize: '0', durationMs: '000' } })] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok && answer.value?.file).toEqual({ name: 'a.mp4', sizeBytes: null, durationMs: null });
  });

  it('refuses a video whose size and lengths are all zero: there is nothing to hold a file to', async () => {
    const verdict = await judged({ fileDetails: { fileName: 'a.mp4', fileSize: '0', durationMs: '0' }, contentDetails: { duration: 'PT0S' } });
    expect(verdict).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
  });

  it('reads a video without file details as one whose owner YouTube did not confirm', async () => {
    fakeFetch(() => json({ items: [item({ fileDetails: undefined })] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok && answer.value?.file).toBeNull();
  });

  it('reads a size or a length that is not a whole number of bytes or milliseconds as none', async () => {
    fakeFetch(() => json({ items: [item({ fileDetails: { fileName: 'a.mp4', fileSize: '12.5', durationMs: '99999999999999999999' } })] }));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok && answer.value?.file).toEqual({ name: 'a.mp4', sizeBytes: null, durationMs: null });
  });

  it('answers null for a video YouTube does not return', async () => {
    fakeFetch(() => json({ items: [] }));
    expect(await readOwnedVideo(TOKEN, VIDEO)).toEqual({ ok: true, value: null });
  });

  it('asks nothing for an id that is not a video’s', async () => {
    const calls = fakeFetch(() => json({ items: [] }));
    const answer = await readOwnedVideo(TOKEN, 'not a video id');
    expect(answer.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('answers YouTube’s refusal as a failure, never as a video', async () => {
    fakeFetch(() => json({ error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }, 403));
    const answer = await readOwnedVideo(TOKEN, VIDEO);
    expect(answer.ok).toBe(false);
  });
});

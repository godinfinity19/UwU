import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { readOwnedVideo } = await import('./owned-video');

/**
 * One video as its owner's sign-in reads it (ADR-173): `videos.list` with the owner-only `fileDetails` part, as the
 * Data API's videos resource reads (2026-12-20: "This data can only be retrieved by the video owner"; `fileSize` and
 * `durationMs` are strings). `fetch` is a fake that records every request.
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
  snippet: { channelId: CHANNEL, title: 'Episode 12', publishedAt: '2026-12-01T10:00:00Z', liveBroadcastContent: 'none' },
  status: { privacyStatus: 'public', uploadStatus: 'processed' },
  fileDetails: { fileName: 'episode-12.mp4', fileSize: '734003200', durationMs: '1812345' },
  ...overrides,
});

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
    // the parts the check reads and no more: the reply to Google names exactly these
    expect(url.searchParams.get('part')?.split(',').sort()).toEqual(['fileDetails', 'snippet', 'status']);
    expect(calls[0]!.url).not.toContain(TOKEN);
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(answer).toEqual({
      ok: true,
      value: {
        videoId: VIDEO,
        channelId: CHANNEL,
        live: 'none',
        privacy: 'public',
        publishedAt: '2026-12-01T10:00:00.000Z',
        file: { name: 'episode-12.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
      },
    });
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

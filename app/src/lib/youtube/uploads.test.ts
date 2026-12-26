import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { durationSeconds, eligibilityOf, readUploadsPlaylist, readUploadsPage, readVideoFacts, MIN_SOURCE_SECONDS } = await import('./uploads');

/**
 * A source channel's uploads at YouTube's boundary (ISSUES PRD-31, ADR-139 amendment #3), against Google's own pages
 * (read 2026-11-26, `docs/research/full-automation-sources.md` §2): the uploads list is the playlist `channels.list`
 * names, read 50 at a time; what a video is comes from `videos.list`; and a video is worked on only when it is
 * public, processed, not live and at least five minutes long. `fetch` is a fake that records every request.
 */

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

const CHANNEL = 'UC' + 'a'.repeat(22);
const UPLOADS = 'UU' + 'a'.repeat(22);
const TOKEN = 'ya29.token';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('durationSeconds', () => {
  it('reads the ISO 8601 durations YouTube writes, a day and more included', () => {
    expect(durationSeconds('PT4M59S')).toBe(299);
    expect(durationSeconds('PT1H2M3S')).toBe(3723);
    expect(durationSeconds('PT15M')).toBe(900);
    expect(durationSeconds('PT45S')).toBe(45);
    expect(durationSeconds('P1DT2H')).toBe(93_600);
  });

  it('answers null for anything that is not such a duration', () => {
    expect(durationSeconds('')).toBeNull();
    expect(durationSeconds('5 minutes')).toBeNull();
    expect(durationSeconds('PT')).toBeNull();
    expect(durationSeconds('P1W')).toBeNull();
  });
});

describe('eligibilityOf', () => {
  const ready = { privacy: 'public', uploadStatus: 'processed', live: 'none', seconds: 600 } as const;

  it('takes a public, processed video of five minutes or more that is not live', () => {
    expect(eligibilityOf(ready)).toBe('eligible');
    expect(eligibilityOf({ ...ready, seconds: MIN_SOURCE_SECONDS })).toBe('eligible');
  });

  it('names why a video is left: too short, live, not public, or not ready yet', () => {
    expect(eligibilityOf({ ...ready, seconds: MIN_SOURCE_SECONDS - 1 })).toBe('short');
    expect(eligibilityOf({ ...ready, live: 'live' })).toBe('live');
    expect(eligibilityOf({ ...ready, live: 'upcoming' })).toBe('live');
    expect(eligibilityOf({ ...ready, privacy: 'unlisted' })).toBe('not-public');
    expect(eligibilityOf({ ...ready, privacy: 'private' })).toBe('not-public');
    expect(eligibilityOf({ ...ready, uploadStatus: 'uploaded' })).toBe('not-ready');
  });

  it('calls a video gone once YouTube has failed, rejected or deleted it', () => {
    expect(eligibilityOf({ ...ready, uploadStatus: 'failed' })).toBe('gone');
    expect(eligibilityOf({ ...ready, uploadStatus: 'rejected' })).toBe('gone');
    expect(eligibilityOf({ ...ready, uploadStatus: 'deleted' })).toBe('gone');
  });

  it('leaves a video whose length cannot be read', () => {
    expect(eligibilityOf({ ...ready, seconds: null })).toBe('short');
  });
});

describe('readUploadsPlaylist', () => {
  it('asks for the signed-in channel’s content details, the token in a header, and answers its uploads list', async () => {
    const calls = fakeFetch([() => json({ items: [{ id: CHANNEL, contentDetails: { relatedPlaylists: { uploads: UPLOADS } } }] })]);
    const answer = await readUploadsPlaylist(TOKEN);
    expect(answer).toEqual({ ok: true, value: { channelId: CHANNEL, uploads: UPLOADS } });
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/channels');
    expect(Object.fromEntries(url.searchParams)).toEqual({ part: 'contentDetails', mine: 'true' });
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]!.url).not.toContain(TOKEN);
  });

  it('answers null when the Google account has no channel', async () => {
    fakeFetch([() => json({ items: [] })]);
    expect(await readUploadsPlaylist(TOKEN)).toEqual({ ok: true, value: null });
  });

  it('reads a refused token as Google’s refusal, never as an empty channel', async () => {
    fakeFetch([() => json({ error: { code: 401, message: 'Invalid Credentials', errors: [{ reason: 'authError' }] } }, 401)]);
    const answer = await readUploadsPlaylist(TOKEN);
    expect(answer.ok).toBe(false);
  });
});

describe('readUploadsPage', () => {
  it('asks for fifty items of the uploads list, with the page it was handed, and answers each video once in order', async () => {
    const calls = fakeFetch([
      () =>
        json({
          nextPageToken: 'CDIQAA',
          items: [
            { contentDetails: { videoId: 'v1aaaaaaaaa', videoPublishedAt: '2026-11-27T10:00:00Z' }, snippet: { title: 'First' } },
            { contentDetails: { videoId: 'v2aaaaaaaaa', videoPublishedAt: '2026-11-26T10:00:00Z' }, snippet: { title: 'Second' } },
            { contentDetails: { videoId: 'v1aaaaaaaaa', videoPublishedAt: '2026-11-27T10:00:00Z' }, snippet: { title: 'First' } },
          ],
        }),
    ]);
    const answer = await readUploadsPage(TOKEN, UPLOADS, 'CAUQAA');
    expect(answer).toEqual({
      ok: true,
      value: {
        next: 'CDIQAA',
        videos: [
          { videoId: 'v1aaaaaaaaa', title: 'First', publishedAt: '2026-11-27T10:00:00.000Z' },
          { videoId: 'v2aaaaaaaaa', title: 'Second', publishedAt: '2026-11-26T10:00:00.000Z' },
        ],
      },
    });
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/playlistItems');
    expect(Object.fromEntries(url.searchParams)).toEqual({ part: 'contentDetails,snippet', playlistId: UPLOADS, maxResults: '50', pageToken: 'CAUQAA' });
  });

  it('asks for the first page without a page token, and answers no next page at the end of the list', async () => {
    const calls = fakeFetch([() => json({ items: [] })]);
    expect(await readUploadsPage(TOKEN, UPLOADS, null)).toEqual({ ok: true, value: { next: null, videos: [] } });
    expect(new URL(calls[0]!.url).searchParams.has('pageToken')).toBe(false);
  });

  it('skips an item without a publication time: a video still private or deleted has none', async () => {
    fakeFetch([() => json({ items: [{ contentDetails: { videoId: 'v3aaaaaaaaa' }, snippet: { title: 'Private video' } }] })]);
    expect(await readUploadsPage(TOKEN, UPLOADS, null)).toEqual({ ok: true, value: { next: null, videos: [] } });
  });

  it('never sends a playlist that is not one, nor a page token that could carry anything else', async () => {
    const calls = fakeFetch([() => json({ items: [] })]);
    expect((await readUploadsPage(TOKEN, 'PL../x', null)).ok).toBe(false);
    expect((await readUploadsPage(TOKEN, UPLOADS, 'a&b=c')).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('readVideoFacts', () => {
  it('asks for the facts of up to fifty videos in one call and reads each one', async () => {
    const calls = fakeFetch([
      () =>
        json({
          items: [
            {
              id: 'v1aaaaaaaaa',
              snippet: { title: 'First', publishedAt: '2026-11-27T10:00:00Z', liveBroadcastContent: 'none', channelId: CHANNEL },
              contentDetails: { duration: 'PT12M3S' },
              status: { uploadStatus: 'processed', privacyStatus: 'public' },
            },
          ],
        }),
    ]);
    const answer = await readVideoFacts(TOKEN, ['v1aaaaaaaaa', 'v2aaaaaaaaa']);
    expect(answer).toEqual({
      ok: true,
      value: [{ videoId: 'v1aaaaaaaaa', title: 'First', publishedAt: '2026-11-27T10:00:00.000Z', channelId: CHANNEL, seconds: 723, privacy: 'public', uploadStatus: 'processed', live: 'none' }],
    });
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/videos');
    expect(Object.fromEntries(url.searchParams)).toEqual({ part: 'snippet,contentDetails,status', id: 'v1aaaaaaaaa,v2aaaaaaaaa', maxResults: '50' });
  });

  const item = (id: string, fileDetails?: object) => ({
    id,
    snippet: { title: 'First', publishedAt: '2026-11-27T10:00:00Z', liveBroadcastContent: 'none' },
    contentDetails: { duration: 'PT12M3S' },
    status: { uploadStatus: 'processed', privacyStatus: 'public' },
    ...(fileDetails ? { fileDetails } : {}),
  });

  it('names no channel where YouTube gave none or a word that is not one', async () => {
    const [bare, odd] = [item('v1aaaaaaaaa'), item('v2aaaaaaaaa')];
    fakeFetch([() => json({ items: [bare, { ...odd, snippet: { ...odd.snippet, channelId: '../someone' } }] })]);
    const answer = await readVideoFacts(TOKEN, ['v1aaaaaaaaa', 'v2aaaaaaaaa']);
    expect(answer.ok && answer.value.map((video) => video.channelId)).toEqual([null, null]);
  });

  it('asks for the file’s own size and length too when told, each a number or none', async () => {
    const ids = ['v1aaaaaaaaa', 'v2aaaaaaaaa', 'v3aaaaaaaaa', 'v4aaaaaaaaa'];
    const calls = fakeFetch([
      () =>
        json({
          items: [
            item(ids[0]!, { fileSize: '557527145', durationMs: '2776131' }),
            // a zero says nothing, and only digits are a number
            item(ids[1]!, { fileSize: '0', durationMs: '12.5' }),
            item(ids[2]!, {}),
            item(ids[3]!),
          ],
        }),
    ]);
    const answer = await readVideoFacts(TOKEN, ids, { files: true });
    const none = { sizeBytes: null, durationMs: null };
    expect(answer.ok && answer.value.map((video) => video.file)).toEqual([{ sizeBytes: 557_527_145, durationMs: 2_776_131 }, none, none, none]);
    expect(answer.ok && answer.value[0]).toMatchObject({ videoId: ids[0], title: 'First', seconds: 723 });
    expect(new URL(calls[0]!.url).searchParams.get('part')).toBe('snippet,contentDetails,status,fileDetails');
  });

  it('neither asks for the file nor answers one unless told', async () => {
    const calls = fakeFetch([() => json({ items: [item('v1aaaaaaaaa', { fileSize: '557527145' })] })]);
    for (const answer of [await readVideoFacts(TOKEN, ['v1aaaaaaaaa']), await readVideoFacts(TOKEN, ['v1aaaaaaaaa'], { files: false })]) {
      expect(answer.ok && answer.value[0]).not.toHaveProperty('file');
    }
    expect(calls.map((call) => new URL(call.url).searchParams.get('part'))).toEqual(['snippet,contentDetails,status', 'snippet,contentDetails,status']);
  });

  it('asks nothing for no video, and refuses an id that is not one before anything is sent', async () => {
    const calls = fakeFetch([() => json({ items: [] })]);
    expect(await readVideoFacts(TOKEN, [])).toEqual({ ok: true, value: [] });
    expect((await readVideoFacts(TOKEN, ['bad id'])).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('reads a value YouTube adds later as what it does not take, never as eligible', async () => {
    fakeFetch([
      () =>
        json({
          items: [
            {
              id: 'v1aaaaaaaaa',
              snippet: { title: 'First', publishedAt: '2026-11-27T10:00:00Z', liveBroadcastContent: 'premiere' },
              contentDetails: { duration: 'PT12M' },
              status: { uploadStatus: 'archived', privacyStatus: 'members' },
            },
          ],
        }),
    ]);
    const answer = await readVideoFacts(TOKEN, ['v1aaaaaaaaa']);
    expect(answer.ok && answer.value[0]).toMatchObject({ privacy: 'other', uploadStatus: 'other', live: 'other' });
    expect(answer.ok && eligibilityOf(answer.value[0]!)).not.toBe('eligible');
  });
});

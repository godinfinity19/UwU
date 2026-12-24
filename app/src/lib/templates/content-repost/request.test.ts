import { describe, expect, it } from 'vitest';

import type { OwnerRecord } from '@/lib/youtube/ownership';

import { buildRunRequest, formatOf, MAX_REQUEST_DESTINATIONS, readRunRequest, type RunRequest } from './request';

const PAGE = 'a0000000-0000-4000-8000-000000000001';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';

const request = (rest: Partial<RunRequest> = {}): RunRequest => ({
  v: 1,
  source: 'youtube',
  videoId: 'dQw4w9WgXcQ',
  title: 'A long talk about shops',
  channel: 'Corner Shop',
  quality: 'max',
  count: 3,
  destinations: [PAGE],
  ...rest,
});

describe('a run’s request, as it is kept with the run', () => {
  it('is built from what the start checked: the video, what its public listing said of it, the choices and the destinations', () => {
    expect(buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: { title: 'A long talk about shops', channel: 'Corner Shop' }, quality: 'max', count: 3, destinations: [PAGE] })).toEqual(
      request(),
    );
    // a video whose listing could not be read is kept without a title: the run goes on
    expect(buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'fast', count: 1, destinations: [] })).toEqual(
      request({ title: null, channel: null, quality: 'fast', count: 1, destinations: [] }),
    );
  });

  it('comes back as it was stored', () => {
    const stored: unknown = JSON.parse(JSON.stringify(request({ destinations: [PAGE, INSTAGRAM] })));
    expect(readRunRequest(stored)).toEqual(request({ destinations: [PAGE, INSTAGRAM] }));
  });

  it('is nothing for a run that kept none, and for anything that is not one: a run never costs its page over it', () => {
    for (const stored of [null, undefined, 'a sentence', 42, [], {}, { v: 2 }, { ...request(), v: 2 }]) expect(readRunRequest(stored)).toBeNull();
    expect(readRunRequest({ ...request(), videoId: 'not-a-video-id!' })).toBeNull();
    expect(readRunRequest({ ...request(), source: 'vimeo' })).toBeNull();
    expect(readRunRequest({ ...request(), quality: 'ultra' })).toBeNull();
    expect(readRunRequest({ ...request(), count: 9 })).toBeNull();
    expect(readRunRequest({ ...request(), destinations: ['not-an-id'] })).toBeNull();
    expect(readRunRequest({ ...request(), destinations: Array.from({ length: MAX_REQUEST_DESTINATIONS + 1 }, () => PAGE) })).toBeNull();
  });

  it('drops any member it does not name, so nothing else stored with a run reaches a page', () => {
    expect(readRunRequest({ ...request(), token: 'kept by mistake', link: 'https://youtu.be/dQw4w9WgXcQ?si=tracker' })).toEqual(request());
  });

  it('keeps a title and a channel no longer than a page shows, cut at a whole character', () => {
    const long = buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: { title: `${'ط'.repeat(300)}`, channel: 'c'.repeat(300) }, quality: 'max', count: 3, destinations: [] });
    expect(Array.from(long.title ?? '')).toHaveLength(200);
    expect(long.channel).toHaveLength(100);
    expect(readRunRequest(long)).toEqual(long);
  });
});

describe('a stories run’s request (StoryX)', () => {
  const stories = buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'max', count: 8, destinations: [], format: 'stories', style: 'passage' });

  it('keeps its format and its style beside the choices, and comes back as it was stored', () => {
    expect(stories).toMatchObject({ format: 'stories', style: 'passage', count: 8 });
    expect(readRunRequest(JSON.parse(JSON.stringify(stories)))).toEqual(stories);
    expect(formatOf(stories)).toBe('stories');
  });

  it('takes up to nine stories where a clips run takes five, and a style the service makes', () => {
    expect(readRunRequest({ ...stories, count: 9 })).not.toBeNull();
    expect(readRunRequest({ ...stories, count: 10 })).toBeNull();
    expect(readRunRequest({ ...stories, style: 'random' })).toBeNull();
    expect(readRunRequest({ ...stories, style: undefined })).toBeNull();
    expect(readRunRequest({ ...request(), count: 6 })).toBeNull();
    expect(readRunRequest({ ...request(), style: 'passage' })).toBeNull();
  });

  it('reads a request kept before stories existed as a clips run, and builds a clips request without a format', () => {
    expect(formatOf(request())).toBe('clips');
    expect(Object.keys(buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'max', count: 3, destinations: [] }))).not.toContain('format');
  });
});

describe('the owner record a YouTube run keeps (ADR-173)', () => {
  const owner: OwnerRecord = {
    videoId: 'dQw4w9WgXcQ',
    channelId: 'UC' + 'a'.repeat(22),
    fileName: 'talk.mp4',
    fileSizeBytes: 557_527_145,
    durationMs: 2_777_000,
    publishedAt: '2026-12-01T10:00:00.000Z',
    privacyStatus: 'public',
  };
  const build = (record: OwnerRecord): RunRequest => buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'max', count: 3, destinations: [], owner: record });
  const storedAndRead = (record: OwnerRecord): OwnerRecord | undefined => readRunRequest(JSON.parse(JSON.stringify(build(record))))?.owner;
  /** The record as a run keeps it: nothing reads the file's name, and a long one could not fit the column. */
  const kept = (record: OwnerRecord): OwnerRecord => ({ ...record, fileName: '' });

  it.each(['fileDetails', 'contentDetails'] as const)('keeps a length read from %s with its source', (durationSource) => {
    expect(storedAndRead({ ...owner, durationSource })).toStrictEqual(kept({ ...owner, durationSource }));
  });

  it('keeps an explicit null source beside no length', () => {
    const sizeOnly: OwnerRecord = { ...owner, durationMs: null, durationSource: null };
    expect(storedAndRead(sizeOnly)).toStrictEqual(kept(sizeOnly));
  });

  it('reads a record kept before sources were named as it was stored: no source invented, its zeros included', () => {
    for (const old of [owner, { ...owner, durationMs: null }, { ...owner, fileSizeBytes: 0, durationMs: 0 }]) {
      const read = readRunRequest({ ...build(owner), owner: old })?.owner;
      expect(read).toStrictEqual(old);
      expect(read).not.toHaveProperty('durationSource');
    }
  });

  it('reads no request whose owner record names a source nobody writes', () => {
    expect(readRunRequest({ ...build(owner), owner: { ...owner, durationSource: 'playlist' } })).toBeNull();
  });
});

describe('the file a run was started on', () => {
  const file = { name: 'talk.mp4', sizeBytes: 557_527_145 };
  const choices = { videoId: 'dQw4w9WgXcQ', facts: null, quality: 'max', count: 3, destinations: [] } as const;

  it('keeps the file’s name and size, and that the server already holds it, and comes back as it was stored', () => {
    // what the page read of the file has a length too, which is not kept
    const read = { ...file, durationMs: 1 };
    const built = buildRunRequest({ ...choices, file: read, ready: true });
    expect(built.file).toStrictEqual(file);
    expect(built.ready).toBe(true);
    expect(readRunRequest(JSON.parse(JSON.stringify(built)))).toEqual(built);
    const handedOver = buildRunRequest({ ...choices, fromGoogle: true });
    expect(readRunRequest(JSON.parse(JSON.stringify(handedOver)))).toMatchObject({ fromGoogle: true });
  });

  it('keeps none of it for a run started without, as every request stored before', () => {
    for (const built of [buildRunRequest(choices), buildRunRequest({ ...choices, ready: false })]) {
      for (const member of ['file', 'ready', 'fromGoogle', 'fileWhole']) expect(built).not.toHaveProperty(member);
    }
    expect(readRunRequest(request())).toEqual(request());
  });

  it('keeps a name no longer than 200 characters, cut at a whole character', () => {
    const built = buildRunRequest({ ...choices, file: { name: '🎬'.repeat(300), sizeBytes: 1 } });
    expect(Array.from(built.file?.name ?? '')).toHaveLength(200);
    expect(readRunRequest(built)).toEqual(built);
  });

  it('reads that the server holds the whole file, with or without a file member, and no other value of these', () => {
    expect(readRunRequest({ ...request(), fileWhole: true })).toEqual(request({ fileWhole: true }));
    for (const wrong of [{ fileWhole: false }, { ready: 'yes' }, { file: { name: 'a.mp4', sizeBytes: 0 } }, { file: { name: 'a.mp4', sizeBytes: 1.5 } }]) {
      expect(readRunRequest({ ...request(), ...wrong }), JSON.stringify(wrong)).toBeNull();
    }
  });

  it('stays under 3,800 bytes at its largest, well inside the column’s 4,096 (migration 0021)', () => {
    const wide = '🎬'.repeat(1024);
    const largest: RunRequest = {
      ...buildRunRequest({
        videoId: 'dQw4w9WgXcQ',
        facts: { title: wide, channel: wide },
        quality: 'max',
        count: 9,
        destinations: Array.from({ length: MAX_REQUEST_DESTINATIONS }, () => PAGE),
        format: 'stories',
        style: 'highlights',
        owner: {
          videoId: 'dQw4w9WgXcQ',
          channelId: 'UC' + 'a'.repeat(22),
          fileName: wide,
          fileSizeBytes: Number.MAX_SAFE_INTEGER,
          durationMs: Number.MAX_SAFE_INTEGER,
          durationSource: 'contentDetails',
          publishedAt: '2026-12-01T10:00:00.000+02:00',
          privacyStatus: 'unlisted',
        },
        file: { name: wide, sizeBytes: Number.MAX_SAFE_INTEGER },
        ready: true,
      }),
      fileWhole: true,
    };
    expect(readRunRequest(largest)).toEqual(largest);
    expect(Buffer.byteLength(JSON.stringify(largest), 'utf8')).toBeLessThan(3800);
  });
});

describe('a clips run’s length (ADR-165)', () => {
  const long = buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'fhd', count: 5, destinations: [], seconds: 180 });

  it('keeps how long its clips were asked to last at least, and comes back as it was stored', () => {
    expect(long).toMatchObject({ quality: 'fhd', count: 5, seconds: 180 });
    expect(readRunRequest(JSON.parse(JSON.stringify(long)))).toEqual(long);
  });

  it('keeps no length for the service’s own clips, and reads none a run does not make or a stories run names', () => {
    expect(Object.keys(buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'max', count: 3, destinations: [] }))).not.toContain('seconds');
    for (const seconds of [29, 241, 180.5, '180']) expect(readRunRequest({ ...long, seconds })).toBeNull();
    expect(readRunRequest({ ...long, format: 'stories', style: 'passage', count: 8 })).toBeNull();
    expect(Object.keys(buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, quality: 'max', count: 8, destinations: [], format: 'stories', style: 'passage', seconds: 180 }))).not.toContain('seconds');
  });
});

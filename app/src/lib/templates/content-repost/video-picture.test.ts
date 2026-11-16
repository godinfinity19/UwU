import { describe, expect, it, vi } from 'vitest';

import { fetchVideoPicture, MAX_PICTURE_BYTES } from './video-picture';

const VIDEO = 'dQw4w9WgXcQ';
/** The first bytes of every JPEG file, then a little of anything. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);

const answering = (body: BodyInit | null, headers: Record<string, string> = { 'content-type': 'image/jpeg' }, status = 200): typeof fetch =>
  vi.fn(async () => new Response(body, { status, headers })) as unknown as typeof fetch;

describe('a video’s public picture', () => {
  it('is read from the address built from the video’s id, once, with a time limit and no redirect followed', async () => {
    const fetcher = answering(JPEG.slice());
    const picture = await fetchVideoPicture(VIDEO, fetcher);
    expect(picture && [...picture]).toEqual([...JPEG]);

    const calls = vi.mocked(fetcher).mock.calls;
    expect(calls).toHaveLength(1);
    const [asked, init] = calls[0] ?? [];
    expect(String(asked)).toBe(`https://i.ytimg.com/vi/${VIDEO}/mqdefault.jpg`);
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('asks nothing about what is not a video’s id: no other address can be built', async () => {
    const fetcher = answering(JPEG.slice());
    for (const id of ['', 'short', `${VIDEO}/../x`, '../../etc/pw', 'dQw4w9WgXc?', `${VIDEO}#`]) expect(await fetchVideoPicture(id, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('is nothing unless it is a small JPEG: this origin never hands on a page, a script or a large file as a picture', async () => {
    const refused = [
      answering(JPEG.slice(), { 'content-type': 'text/html' }),
      answering('<html><script>alert(1)</script></html>', { 'content-type': 'image/jpeg' }),
      answering('<svg xmlns="http://www.w3.org/2000/svg"/>', { 'content-type': 'image/svg+xml' }),
      answering(JPEG.slice(), { 'content-type': 'image/jpeg', 'content-length': String(MAX_PICTURE_BYTES + 1) }),
      answering(new Uint8Array(MAX_PICTURE_BYTES + 1).fill(0xff)),
      answering(new Uint8Array(0)),
      answering('Not Found', { 'content-type': 'image/jpeg' }, 404),
      answering(null, { location: 'https://elsewhere.example.com/x.jpg' }, 302),
      (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    ];
    for (const fetcher of refused) expect(await fetchVideoPicture(VIDEO, fetcher)).toBeNull();
  });
});

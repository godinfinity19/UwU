import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { fetchAccountPicture, MAX_ACCOUNT_PICTURE_BYTES, pictureTypeOf } = await import('./account-picture');
const { isAccountPictureUrl } = await import('./account-picture-url');

/**
 * A channel's picture, as the control plane reads it for a page: only from an address on YouTube's picture hosts, once,
 * with a time limit and no redirect followed, and handed on only when its own bytes say it is a small picture.
 */

const PICTURE = 'https://yt3.ggpht.com/ytc/AIdro_abc123=s240-c-k-c0x00ffffff-no-rj';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);

const answering = (body: BodyInit | null, headers: Record<string, string> = { 'content-type': 'image/jpeg' }, status = 200): typeof fetch =>
  vi.fn(async () => new Response(body, { status, headers })) as unknown as typeof fetch;

describe('isAccountPictureUrl', () => {
  it('takes an https address on one of the hosts YouTube serves channel pictures from', () => {
    expect(isAccountPictureUrl(PICTURE)).toBe(true);
    expect(isAccountPictureUrl('https://yt3.googleusercontent.com/abc=s88-c-k-c0x00ffffff-no-rj')).toBe(true);
  });

  it('takes nothing else: another host, a look-alike, http, a port, a user, nothing, or too long', () => {
    for (const url of [
      'https://evil.example.com/a.jpg',
      'https://yt3.ggpht.com.evil.example.com/a.jpg',
      'https://evilyt3.ggpht.com/a.jpg',
      'http://yt3.ggpht.com/a.jpg',
      'https://yt3.ggpht.com:8443/a.jpg',
      'https://me@yt3.ggpht.com/a.jpg',
      'javascript:alert(1)',
      'yt3.ggpht.com/a.jpg',
      '',
      `https://yt3.ggpht.com/${'a'.repeat(600)}`,
    ]) {
      expect(isAccountPictureUrl(url), url).toBe(false);
    }
  });
});

describe('pictureTypeOf', () => {
  it('names a JPEG, a PNG and a WebP picture by their first bytes, and nothing else', () => {
    expect(pictureTypeOf(JPEG)).toBe('image/jpeg');
    expect(pictureTypeOf(PNG)).toBe('image/png');
    expect(pictureTypeOf(WEBP)).toBe('image/webp');
    expect(pictureTypeOf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(pictureTypeOf(new Uint8Array(0))).toBeNull();
  });
});

describe('fetchAccountPicture', () => {
  it('reads the kept address once, with a time limit and no redirect followed, and says what the picture is', async () => {
    const fetcher = answering(PNG.slice(), { 'content-type': 'image/png' });
    const picture = await fetchAccountPicture(PICTURE, fetcher);
    expect(picture?.type).toBe('image/png');
    expect(picture && [...picture.bytes]).toEqual([...PNG]);
    const calls = vi.mocked(fetcher).mock.calls;
    expect(calls).toHaveLength(1);
    const [asked, init] = calls[0] ?? [];
    expect(String(asked)).toBe(PICTURE);
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('asks nothing of an address that is not one of YouTube’s picture hosts', async () => {
    const fetcher = answering(JPEG.slice());
    for (const url of ['https://evil.example.com/a.jpg', 'http://yt3.ggpht.com/a.jpg', '']) expect(await fetchAccountPicture(url, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('is nothing unless it is a small picture: this origin never hands on a page, a script or a large file', async () => {
    const refused = [
      answering(JPEG.slice(), { 'content-type': 'text/html' }),
      answering('<html><script>alert(1)</script></html>', { 'content-type': 'image/jpeg' }),
      answering('<svg xmlns="http://www.w3.org/2000/svg"/>', { 'content-type': 'image/svg+xml' }),
      answering(JPEG.slice(), { 'content-type': 'image/jpeg', 'content-length': String(MAX_ACCOUNT_PICTURE_BYTES + 1) }),
      answering(new Uint8Array(MAX_ACCOUNT_PICTURE_BYTES + 1).fill(0xff)),
      answering(new Uint8Array(0)),
      answering('Not Found', { 'content-type': 'image/jpeg' }, 404),
      answering(null, { location: 'https://elsewhere.example.com/x.jpg' }, 302),
      (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    ];
    for (const fetcher of refused) expect(await fetchAccountPicture(PICTURE, fetcher)).toBeNull();
  });
});

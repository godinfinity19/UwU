import { afterEach, describe, expect, it, vi } from 'vitest';

import { farStorage } from '@/test/far-storage';
import { videoBytes, zipOf, type ZipFile } from '@/test/zip-builder';

vi.mock('server-only', () => ({}));

const { findFile } = await import('./find-file');

const FOLDER = 'Takeout/YouTube/videos/';
const FIRST = 'https://storage.googleapis.com/export/1.zip?X-Goog-Signature=one';
const SECOND = 'https://europe.storage.googleapis.com/export/2.zip?X-Goog-Signature=two';

const video = (title: string, size: number, seed = size, more: Partial<ZipFile> = {}): ZipFile => ({ name: `${FOLDER}${title}`, bytes: videoBytes(size, seed), ...more });

function store(archives: Readonly<Record<string, readonly ZipFile[]>>) {
  const storage = farStorage(Object.fromEntries(Object.entries(archives).map(([address, files]) => [address, zipOf(files)])));
  vi.stubGlobal('fetch', storage.fetch);
  return storage;
}

afterEach(() => vi.unstubAllGlobals());

describe('the one file of a person’s export that is a video of theirs', () => {
  it('is found by its size, with the numbers its bytes are fetched by', async () => {
    const shop = videoBytes(5000, 9);
    store({ [FIRST]: [video('Opening day.mp4', 4000), { name: `${FOLDER}The shop.mp4`, bytes: shop, deflate: true }, video('videos.csv', 5000)] });
    const found = await findFile([FIRST], { title: 'Another title now', sizeBytes: 5000 });
    expect(found).toMatchObject({ ok: true, file: { at: 0, size: 5000, method: 'deflated' } });
    if (!found.ok) return;
    const { offset, packed, crc } = found.file;
    const { inflateRawSync, crc32 } = await import('node:zlib');
    const whole = zipOf([video('Opening day.mp4', 4000), { name: `${FOLDER}The shop.mp4`, bytes: shop, deflate: true }, video('videos.csv', 5000)]);
    expect(new Uint8Array(inflateRawSync(await whole.read(offset, packed)))).toEqual(shop);
    expect(crc).toBe(crc32(shop));
  });

  it('costs the list of an archive of ten videos and none of their bytes', async () => {
    const ten = Array.from({ length: 10 }, (_, n) => video(`Episode ${n}.mp4`, 200_000 + n));
    const storage = store({ [FIRST]: ten });
    expect(await findFile([FIRST], { title: 'x', sizeBytes: 200_007 })).toMatchObject({ ok: true, file: { size: 200_007, packed: 200_007 } });
    // the end of the archive (64 KB and its records), its list, and the header in front of each of the ten
    expect(storage.given()).toBeLessThan(70_000);
    // none may hold the read for ever, or follow an answer elsewhere
    expect(storage.requests.every((request) => request.redirect === 'manual' && request.range !== null && request.isTimed)).toBe(true);
  });

  it('is found in whichever archive holds it, and no archive after that one is opened', async () => {
    const storage = store({ [FIRST]: [video('One.mp4', 300)], [SECOND]: [video('Two.mp4', 400)], 'https://storage.googleapis.com/3.zip': [video('Three.mp4', 500)] });
    expect(await findFile([FIRST, SECOND, 'https://storage.googleapis.com/3.zip'], { title: 'Two', sizeBytes: 400 })).toMatchObject({ ok: true, file: { at: 1 } });
    expect(storage.requests.map((request) => request.address)).not.toContain('https://storage.googleapis.com/3.zip');
  });

  it('is found by its title when Google made another file of it, or YouTube says no size', async () => {
    store({ [FIRST]: [video('A day, at the shop?.mp4', 900), video('A day at the shop.json', 20), video('Another.mp4', 800)] });
    for (const sizeBytes of [12_345, null]) {
      expect(await findFile([FIRST], { title: 'A day at the shop', sizeBytes })).toMatchObject({ ok: true, file: { size: 900 } });
    }
  });

  it('is never guessed: two files of the title, two of the size, or none', async () => {
    store({ [FIRST]: [video('Same.mp4', 100), video('Same(1).mp4', 200), video('Same (2).mp4', 300)], [SECOND]: [video('A.mp4', 400, 1), video('B.mp4', 400, 2)] });
    expect(await findFile([FIRST, SECOND], { title: 'Same', sizeBytes: null })).toEqual({ ok: false, why: 'several' });
    expect(await findFile([FIRST, SECOND], { title: 'C', sizeBytes: 400 })).toEqual({ ok: false, why: 'several' });
    expect(await findFile([FIRST, SECOND], { title: 'B', sizeBytes: 400 })).toMatchObject({ ok: true, file: { at: 1, size: 400 } });
    expect(await findFile([FIRST, SECOND], { title: 'Unknown', sizeBytes: 7 })).toEqual({ ok: false, why: 'not-in-export' });
    // a title of signs alone names every file and none
    expect(await findFile([FIRST, SECOND], { title: '???', sizeBytes: null })).toEqual({ ok: false, why: 'not-in-export' });
  });

  it('is looked for in the other archives when one is refused, and that one is said when the video is nowhere', async () => {
    const storage = store({ [FIRST]: [video('One.mp4', 300)], [SECOND]: [video('Two.mp4', 400)] });
    storage.answers(FIRST, () => new Response('not a zip at all', { status: 206, headers: { 'content-range': 'bytes 0-15/16' } }));
    expect(await findFile([FIRST, SECOND], { title: 'Two', sizeBytes: 400 })).toMatchObject({ ok: true, file: { at: 1 } });
    expect((await findFile([FIRST, SECOND], { title: 'Nine', sizeBytes: 9 })).ok).toBe(false);
    // by its title alone it is not taken: the archive that could not be read may hold its twin
    expect(await findFile([FIRST, SECOND], { title: 'Two', sizeBytes: 9 })).toMatchObject({ ok: false });
  });

  it.each([
    ['another host', 'https://storage.example.com/1.zip'],
    ['a host that only ends like Google’s', 'https://evilstorage.googleapis.com/1.zip'],
    ['no https', 'http://storage.googleapis.com/1.zip'],
    ['a host that only begins like Google’s', 'https://storage.googleapis.com.example.com/1.zip'],
    ['another port', 'https://storage.googleapis.com:8443/1.zip'],
    ['a name and a password', 'https://a:b@storage.googleapis.com/1.zip'],
    ['no address', 'storage'],
  ])('is asked for at Google’s storage alone: not %s', async (_what, address) => {
    const storage = store({ [address]: [video('One.mp4', 300)] });
    expect(await findFile([address], { title: 'One', sizeBytes: 300 })).toEqual({ ok: false, why: 'damaged' });
    expect(storage.requests).toEqual([]);
  });

  it('takes no bytes answered for another range than it asked, whatever they hold', async () => {
    const storage = store({ [FIRST]: [video('One.mp4', 300)] });
    vi.stubGlobal('fetch', async (address: string, init: RequestInit) => {
      const res = await storage.fetch(address, init);
      const shifted = res.headers.get('content-range')?.replace(/bytes (\d+)-/, (_, first) => `bytes ${Number(first) + 1}-`) ?? '';
      return new Response(res.body, { status: 206, headers: { 'content-range': shifted } });
    });
    expect(await findFile([FIRST], { title: 'One', sizeBytes: 300 })).toEqual({ ok: false, why: 'unreadable' });
  });

  it.each([
    ['an address past its hours', () => new Response('<Error/>', { status: 403 })],
    ['a store that is down', () => new Response(null, { status: 503 })],
    ['a redirect, which is not followed', () => new Response(null, { status: 302, headers: { location: FIRST } })],
    ['the whole archive in place of a range', () => new Response('x'.repeat(100), { status: 200 })],
    ['another range than was asked for', () => new Response('x', { status: 206, headers: { 'content-range': 'bytes 5-5/100' } })],
    ['the range said of the whole archive', () => new Response('x', { status: 200, headers: { 'content-range': 'bytes 0-0/100' } })],
    ['more than was asked for, without an end', () => new Response(new ReadableStream({ pull: (stream) => stream.enqueue(new Uint8Array(1024)) }), { status: 206, headers: { 'content-range': 'bytes 0-0/100' } })],
    ['no range said', () => new Response('x', { status: 206 })],
  ])('may be read another time after %s, and the address is in no word of ours', async (_what, make) => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = store({ [FIRST]: [video('One.mp4', 300)] });
    storage.answers(FIRST, make);
    expect(await findFile([FIRST], { title: 'One', sizeBytes: 300 })).toEqual({ ok: false, why: 'unreadable' });
    expect(JSON.stringify(said.mock.calls)).not.toContain('Signature');
    said.mockRestore();
  });
});

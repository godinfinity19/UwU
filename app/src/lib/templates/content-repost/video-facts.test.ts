import { describe, expect, it, vi } from 'vitest';

import { lookUpVideo } from './video-facts';

const VIDEO = 'dQw4w9WgXcQ';

const answering = (body: unknown, init: ResponseInit = {}): typeof fetch =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init })) as unknown as typeof fetch;

describe('a video’s public title and channel', () => {
  it('asks YouTube’s public listing about the address built from the id, once, with a time limit and no redirect followed', async () => {
    const fetcher = answering({ title: 'A long talk about shops', author_name: 'Corner Shop', html: '<iframe></iframe>' });
    expect(await lookUpVideo(VIDEO, fetcher)).toEqual({ title: 'A long talk about shops', channel: 'Corner Shop' });

    const calls = vi.mocked(fetcher).mock.calls;
    expect(calls).toHaveLength(1);
    const [asked, init] = calls[0] ?? [];
    const url = new URL(String(asked));
    expect(`${url.origin}${url.pathname}`).toBe('https://www.youtube.com/oembed');
    expect(url.searchParams.get('url')).toBe(`https://www.youtube.com/watch?v=${VIDEO}`);
    expect(url.searchParams.get('format')).toBe('json');
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('asks nothing about what is not a video’s id', async () => {
    const fetcher = answering({ title: 'x' });
    // nothing, a short word, an id with a query glued on, a path, an id one character short, and one that ends in a character an id never has
    for (const id of ['', 'short', `${VIDEO}&v=other`, '../../etc/hosts', VIDEO.slice(0, 10), `${VIDEO.slice(0, 10)}?`]) expect(await lookUpVideo(id, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps a title on one line, and a channel only when there is one', async () => {
    expect(await lookUpVideo(VIDEO, answering({ title: '  A talk\n in  two lines\t', author_name: '   ' }))).toEqual({ title: 'A talk in two lines', channel: null });
    expect(await lookUpVideo(VIDEO, answering({ title: 'No channel named' }))).toEqual({ title: 'No channel named', channel: null });
  });

  it('is nothing, never a failure, when the listing cannot be read: a run goes on without a title', async () => {
    const refused = [
      answering('Not Found', { status: 404 }),
      answering('Unauthorized', { status: 401 }),
      answering('<html>not json</html>'),
      answering({ author_name: 'No title' }),
      answering({ title: '' }),
      answering({ title: 42 }),
      answering({ title: 'x'.repeat(40_000) }),
      (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    ];
    for (const fetcher of refused) expect(await lookUpVideo(VIDEO, fetcher)).toBeNull();
  });
});

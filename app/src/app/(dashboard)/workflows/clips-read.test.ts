import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { NoAnswerError } from '@/lib/net/ask-over-http';

import type { ClipsRunView } from './clips-actions';
import { readRunOverHttp, runReadAddress } from './clips-read';

/**
 * A run read over HTTP (ADR-169): the page asks its own route, never a server action, so the read has its own time
 * limit and holds nothing else of the page. What is promised: the server's answer comes back as it said it, a
 * refusal included; anything that is not an answer (a gateway's page, a body of another shape) is thrown, so the
 * follow counts it as a passing failure; and the read listens to its signal.
 */

const RUN = '77777777-7777-4777-8777-777777777777';
const RUNNING: ClipsRunView = { status: 'running', progress: null, error: null, clips: [], dropped: [], format: 'clips', madeAsAsked: true, hooks: null };

type Asked = { readonly url: string; readonly init: RequestInit | undefined };

function server(answer: () => Response): { fetcher: typeof fetch; asked: Asked[] } {
  const asked: Asked[] = [];
  const fetcher = ((input: RequestInfo | URL, init?: RequestInit) => {
    asked.push({ url: String(input), init });
    return Promise.resolve(answer());
  }) as typeof fetch;
  return { fetcher, asked };
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const signal = (): AbortSignal => new AbortController().signal;

describe('a run read over HTTP', () => {
  it('asks its own route for the run, uncached, with the signal it was given', async () => {
    const { fetcher, asked } = server(() => json(ok(RUNNING)));
    const given = signal();
    await readRunOverHttp(fetcher, RUN, given);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.url).toBe(`/api/clips/${RUN}`);
    expect(asked[0]?.init).toMatchObject({ cache: 'no-store', signal: given });
  });

  it('keeps a run id from ever leaving its place in the address', () => {
    expect(runReadAddress('a/b?c#d')).toBe('/api/clips/a%2Fb%3Fc%23d');
  });

  it("hands back the server's view, and its refusal, as the server said them", async () => {
    expect(await readRunOverHttp(server(() => json(ok(RUNNING))).fetcher, RUN, signal())).toEqual(ok(RUNNING));
    expect(await readRunOverHttp(server(() => json(fail('clips.err.engine'))).fetcher, RUN, signal())).toEqual(fail('clips.err.engine'));
  });

  it("throws on a page that is not the answer: a gateway's error, a body that is not JSON, or JSON of another shape", async () => {
    const gateway = server(() => new Response('<html>502 Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
    await expect(readRunOverHttp(gateway.fetcher, RUN, signal())).rejects.toBeInstanceOf(NoAnswerError);
    const html = server(() => new Response('<html>sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    await expect(readRunOverHttp(html.fetcher, RUN, signal())).rejects.toBeInstanceOf(NoAnswerError);
    for (const body of [null, [], { ok: true }, { ok: true, value: { status: 'running' } }, { ok: false }, { status: 'running' }]) {
      await expect(readRunOverHttp(server(() => json(body)).fetcher, RUN, signal())).rejects.toBeInstanceOf(NoAnswerError);
    }
  });

  it('lets the network\'s own failure through, for the follow to count', async () => {
    const dropped = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;
    await expect(readRunOverHttp(dropped, RUN, signal())).rejects.toBeInstanceOf(TypeError);
  });
});

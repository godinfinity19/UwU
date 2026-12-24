import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { NoAnswerError } from '@/lib/net/ask-over-http';

import { advanceOverHttp, askReadyOverHttp, readFactsOverHttp, readPublishingOverHttp } from './publishing-read';

/**
 * What a workflow page reads and asks over HTTP beside its runs (ADR-169): each asks its own route, and a body of
 * another shape is never read as an answer.
 */

const RUN = '77777777-7777-4777-8777-777777777777';
const asked: { url: string; method: string }[] = [];
const server = (body: unknown): typeof fetch =>
  ((input: RequestInfo | URL, init?: RequestInit) => {
    asked.push({ url: String(input), method: init?.method ?? 'GET' });
    return Promise.resolve(Response.json(body));
  }) as typeof fetch;
const { signal } = new AbortController();

const STATE = ok({ accounts: [], publications: [], drafts: [] });
const PUBLICATIONS = ok({ publications: [] });

describe('what a workflow page asks over HTTP', () => {
  it('reads a run’s publishing and asks for it to be moved at one address, the move a POST', async () => {
    asked.length = 0;
    expect(await readPublishingOverHttp(server(STATE), RUN, signal)).toEqual(STATE);
    expect(await advanceOverHttp(server(PUBLICATIONS), RUN)).toEqual(PUBLICATIONS);
    expect(asked).toEqual([
      { url: `/api/clips/${RUN}/publishing`, method: 'GET' },
      { url: `/api/clips/${RUN}/publishing`, method: 'POST' },
    ]);
  });

  it('reads a window’s accounts in one address, every id in it as it is', async () => {
    asked.length = 0;
    const facts = ok({ a1: fail('pub.err.expired') });
    expect(await readFactsOverHttp(server(facts), ['a1', 'b&account=c'])).toEqual(facts);
    expect(asked).toEqual([{ url: '/api/publishing-accounts/facts?account=a1&account=b%26account%3Dc', method: 'GET' }]);
  });

  it('asks whether clips can be made on a connection, its id never leaving its place', async () => {
    asked.length = 0;
    expect(await askReadyOverHttp(server(ok({ ready: false })), 'a/b', signal)).toEqual(ok({ ready: false }));
    expect(asked).toEqual([{ url: '/api/engines/a%2Fb/clips', method: 'GET' }]);
  });

  it('hands back a refusal, and throws on a value it cannot read', async () => {
    expect(await readPublishingOverHttp(server(fail('err.signIn')), RUN, signal)).toEqual(fail('err.signIn'));
    const noAnswer = (answer: Promise<unknown>): Promise<void> => expect(answer).rejects.toBeInstanceOf(NoAnswerError);
    for (const value of [null, {}, { accounts: [], publications: [] }, { accounts: [], drafts: [] }, { publications: [], drafts: [] }]) {
      await noAnswer(readPublishingOverHttp(server({ ok: true, value }), RUN, signal));
    }
    await noAnswer(advanceOverHttp(server({ ok: true, value: {} }), RUN));
    for (const value of [null, [], { a1: null }, { a1: { value: 1 } }]) await noAnswer(readFactsOverHttp(server({ ok: true, value }), ['a1']));
    await noAnswer(askReadyOverHttp(server({ ok: true, value: { ready: 'yes' } }), 'c1', signal));
  });
});

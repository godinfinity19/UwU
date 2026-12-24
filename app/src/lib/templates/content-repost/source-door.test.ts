import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { askAboutSource, sendStretch } from './source-door';

vi.mock('server-only', () => ({}));

const BASE = 'https://n8n.shop.example.com';
const RUN_KEY = 'b'.repeat(64);
const door = { baseUrl: BASE, runKey: RUN_KEY };

type Call = { url: string; init: RequestInit | undefined };
let calls: Call[];

function respond(handler: () => Response): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, init });
    return Promise.resolve(handler());
  });
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const headersOf = (call: Call | undefined): Record<string, string> => (call?.init?.headers ?? {}) as Record<string, string>;

/** The token's claims, after its signature is checked with the run key: a door takes no other. */
function claimsOf(call: Call | undefined): Record<string, unknown> {
  const token = headersOf(call).authorization?.replace(/^Bearer /, '') ?? '';
  const [head = '', body = '', signature = ''] = token.split('.');
  expect(createHmac('sha256', RUN_KEY).update(`${head}.${body}`).digest('base64url')).toBe(signature);
  return JSON.parse(Buffer.from(body, 'base64url').toString()) as Record<string, unknown>;
}

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the engine’s doors for a run’s own file (ADR-173)', () => {
  it('sends a stretch as its bytes, with where it sits in the query and a token for this door', async () => {
    respond(() => json({ received: 4, total: 10, complete: false }));
    const answer = await sendStretch(door, '1385', 0, 10, new Uint8Array([1, 2, 3, 4]));
    expect(answer).toEqual({ ok: true, value: { received: 4, total: 10, complete: false } });
    const call = calls[0];
    expect(call?.url).toBe(`${BASE}/webhook/uwu/content-repost/source?runId=1385&offset=0&total=10`);
    expect(call?.init?.method).toBe('POST');
    expect(headersOf(call)['content-type']).toBe('application/octet-stream');
    expect(call?.init?.body).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(claimsOf(call)).toMatchObject({ sub: 'source' });
  });

  it('asks how much came in with the run’s id and nothing else', async () => {
    respond(() => json({ received: 10, total: 10, complete: true }));
    expect(await askAboutSource(door, '1385')).toEqual({ ok: true, value: { received: 10, total: 10, complete: true } });
    expect(calls[0]?.url).toBe(`${BASE}/webhook/uwu/content-repost/source/state`);
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ runId: '1385' });
  });

  it('sends nothing that is not a stretch of a run’s file', async () => {
    respond(() => json({}));
    expect((await sendStretch(door, '../x', 0, 10, new Uint8Array(4))).ok).toBe(false);
    expect((await sendStretch(door, '1385', 8, 10, new Uint8Array(4))).ok).toBe(false);
    expect((await sendStretch(door, '1385', 0, 10, new Uint8Array(0))).ok).toBe(false);
    expect((await askAboutSource(door, 'x y')).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('keeps no answer that does not add up', async () => {
    for (const body of [{ received: 11, total: 10, complete: false }, { received: 10, total: 10, complete: false }, { received: 4, total: 10 }]) {
      respond(() => json(body));
      expect((await sendStretch(door, '1385', 0, 10, new Uint8Array(4))).ok).toBe(false);
    }
  });

  it('sends a stretch again when its connection drops: the same stretch twice is written once', async () => {
    let sent = 0;
    respond(() => {
      sent += 1;
      if (sent === 1) throw new TypeError('fetch failed');
      return json({ received: 4, total: 10, complete: false });
    });
    expect(await sendStretch(door, '1385', 0, 10, new Uint8Array([1, 2, 3, 4]))).toEqual({ ok: true, value: { received: 4, total: 10, complete: false } });
    expect(sent).toBe(2);
  });

  it('says the refusal by its status: the run goes on from what came in after a 409', async () => {
    respond(() => json({ error: 'out-of-order' }, 409));
    expect(await sendStretch(door, '1385', 0, 10, new Uint8Array(4))).toMatchObject({ ok: false, error: { kind: 'rejected', status: 409 } });
  });
});

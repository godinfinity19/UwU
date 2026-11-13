import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_LIST_ITEMS } from '@/lib/engines/limits';

import {
  askAboutRun,
  askForClip,
  askToStart,
  clipTypeOf,
  MAX_CLIP_BYTES,
  RUN_KEY_CREDENTIAL_ID,
  RUN_WORKFLOW_ID,
  RUN_WORKFLOW_NAME,
  setRunKey,
} from './engine';
import filesDocument from './n8n-files-workflow.json';
import runDocument from './n8n-workflow.json';

/**
 * The template's calls to the engine, at their boundary: a fake `fetch` plays the engine, and each assertion
 * is a promise the calls make. The API key goes only to the engine's API, never to a door; a door gets a token
 * signed with the run key that expires in a minute; an answer is kept only as far as a schema with ceilings
 * names it; and a clip is handed on as a stream, its type and length checked before a byte of it passes.
 */

const BASE = 'https://n8n.shop.example.com';
const RUN_KEY = 'b'.repeat(64);
const door = { baseUrl: BASE, runKey: RUN_KEY };
const creds = { baseUrl: BASE, apiKey: 'the-shop-key' }; // made up, short so the secret gate does not take it for a key
const VIDEO = 'dQw4w9WgXcQ';

type Call = { url: string; init: RequestInit | undefined };
let calls: Call[];

function respond(handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return Promise.resolve(handler(url, init));
  });
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const headersOf = (call: Call | undefined): Record<string, string> => (call?.init?.headers ?? {}) as Record<string, string>;
const bodyOf = (call: Call | undefined): unknown => JSON.parse(String(call?.init?.body));

/** A door's address, from the path its workflow document opens it on. */
function doorUrl(nodeName: string): string {
  const node = [...runDocument.nodes, ...filesDocument.nodes].find((n) => n.name === nodeName);
  return `${BASE}/webhook/${String((node?.parameters as { path?: string } | undefined)?.path)}`;
}

/** The token a door was sent, checked as the engine checks it: signed with the run key, HS256, a minute to live. */
function tokenOf(call: Call | undefined): { sub: string; iat: number; exp: number } {
  const [header = '', claims = '', signature = ''] = (headersOf(call).authorization ?? '').replace(/^Bearer /, '').split('.');
  expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
  expect(signature).toBe(createHmac('sha256', RUN_KEY).update(`${header}.${claims}`).digest('base64url'));
  const said = JSON.parse(Buffer.from(claims, 'base64url').toString()) as { sub: string; iat: number; exp: number };
  expect(said.exp - said.iat).toBe(60);
  expect(Math.abs(said.iat - Date.now() / 1000)).toBeLessThan(5);
  return said;
}

/** A door is sent a token and nothing that names a key. */
function expectNoKey(call: Call | undefined): void {
  expect(Object.keys(headersOf(call)).map((name) => name.toLowerCase())).not.toContain('x-n8n-api-key');
  expect(JSON.stringify(call?.init?.body ?? '')).not.toContain(creds.apiKey);
  expect(JSON.stringify(call?.init?.body ?? '')).not.toContain(RUN_KEY);
}

const REPORT = {
  seq: 7,
  stages: [
    { id: 'fetch-info', expected: 20, state: 'done', elapsed: 11.5 },
    { id: 'pick', expected: 2, state: 'running', fraction: 0.5, elapsed: 1 },
    { id: 'store', expected: 3, state: 'pending' },
  ],
};

const runningView = {
  runId: '42',
  workflowId: RUN_WORKFLOW_ID,
  workflowName: RUN_WORKFLOW_NAME,
  status: 'running',
  startedAt: '2026-11-13T10:00:00.000Z',
  finishedAt: null,
  error: null,
  progress: REPORT,
  kind: 'clips',
  result: {},
};

const succeededView = {
  ...runningView,
  status: 'succeeded',
  finishedAt: '2026-11-13T10:21:00.000Z',
  result: {
    clips: [
      { n: 1, file: 'clip-1.mp4', poster: 'clip-1.jpg', seconds: 74.2, bytes: 31_457_280, from: 120.5, to: 196, checks: [] },
      { n: 3, file: 'clip-3.mp4', poster: 'clip-3.jpg', seconds: 88, bytes: 40_000_000, from: 900, to: 990, checks: ['loudness-off'] },
    ],
    dropped: [{ n: 2, stage: 'inspect', why: 'black-picture' }],
  },
};

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('setRunKey', () => {
  it('writes the run key into the engine’s JWT credential through its API, with the API key as a header', async () => {
    respond(() => json({ id: RUN_KEY_CREDENTIAL_ID, name: 'UwU run key', type: 'jwtAuth' }));
    expect(await setRunKey(creds, RUN_KEY)).toEqual({ ok: true, value: undefined });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${BASE}/api/v1/credentials/uwuRunKey0000001`);
    expect(calls[0]?.init?.method).toBe('PATCH');
    expect(headersOf(calls[0])['X-N8N-API-KEY']).toBe(creds.apiKey);
    expect(bodyOf(calls[0])).toEqual({ data: { keyType: 'passphrase', secret: RUN_KEY, algorithm: 'HS256' } });
    expect(calls[0]?.init?.redirect).toBe('manual');
  });

  it('keeps the path an engine is served under', async () => {
    respond(() => json({}));
    await setRunKey({ ...creds, baseUrl: 'https://shop.example.com/n8n/' }, RUN_KEY);
    expect(calls[0]?.url).toBe('https://shop.example.com/n8n/api/v1/credentials/uwuRunKey0000001');
  });

  it('answers the engine’s refusal as a value: a key it does not take, and a key without the permission', async () => {
    respond(() => json({ message: 'unauthorized' }, 401));
    expect(await setRunKey(creds, RUN_KEY)).toEqual({ ok: false, error: { kind: 'unauthorized' } });

    respond(() => json({ message: 'Forbidden: missing scope credential:update' }, 403));
    expect(await setRunKey(creds, RUN_KEY)).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'Forbidden: missing scope credential:update' } });
  });

  it('sends nothing to an address that is not http(s)', async () => {
    respond(() => json({}));
    expect((await setRunKey({ ...creds, baseUrl: 'ftp://n8n.shop.example.com' }, RUN_KEY)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('askToStart', () => {
  it('knocks on the start door with a token for a run, and sends the video’s own address, never a key', async () => {
    respond(() => json({ runId: '42', status: 'queued', stages: ['fetch-info', 'pick', 'store'] }, 202));
    expect(await askToStart(door, VIDEO)).toEqual({ ok: true, value: { runId: '42' } });

    expect(calls[0]?.url).toBe(doorUrl('Run requested'));
    expect(calls[0]?.init?.method).toBe('POST');
    expect(bodyOf(calls[0])).toEqual({ kind: 'clips', input: { link: `https://www.youtube.com/watch?v=${VIDEO}` } });
    expect(tokenOf(calls[0]).sub).toBe('run');
    expectNoKey(calls[0]);
  });

  it('reads the engine’s execution id as text, and refuses one the media service would not take', async () => {
    respond(() => json({ runId: 1234 }, 202));
    expect(await askToStart(door, VIDEO)).toEqual({ ok: true, value: { runId: '1234' } });

    respond(() => json({ runId: '../1234' }, 202));
    expect((await askToStart(door, VIDEO)).ok).toBe(false);
    respond(() => json({ status: 'queued' }, 202));
    expect((await askToStart(door, VIDEO)).ok).toBe(false);
  });

  it('sends nothing for an id that is not a video’s', async () => {
    respond(() => json({ runId: '42' }, 202));
    for (const id of ['dQw4w9WgXc', 'dQw4w9WgXc&', `${VIDEO}&list=x`, '']) {
      expect((await askToStart(door, id)).ok).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });

  it('answers a refused token and a missing door as values', async () => {
    respond(() => json({ message: 'Authorization data is wrong!' }, 403));
    expect(await askToStart(door, VIDEO)).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'Authorization data is wrong!' } });

    respond(() => json({ message: 'The requested webhook "POST uwu/content-repost" is not registered.' }, 404));
    expect(await askToStart(door, VIDEO)).toMatchObject({ ok: false, error: { kind: 'rejected', status: 404 } });
  });
});

describe('askAboutRun', () => {
  it('asks the run door where a run is, with a token, and reads its progress', async () => {
    respond(() => json(runningView));
    const res = await askAboutRun(door, '42');

    expect(calls[0]?.url).toBe(doorUrl('Run asked about'));
    expect(bodyOf(calls[0])).toEqual({ runId: '42' });
    expect(tokenOf(calls[0]).sub).toBe('view');
    expectNoKey(calls[0]);
    expect(res).toEqual({ ok: true, value: { status: 'running', finishedAt: null, error: null, progress: REPORT, clips: [], dropped: [] } });
  });

  it('keeps of a finished run only what the page shows: never a file name, a poster or where a clip was cut', async () => {
    respond(() => json(succeededView));
    const res = await askAboutRun(door, '42');

    expect(res).toEqual({
      ok: true,
      value: {
        status: 'succeeded',
        finishedAt: '2026-11-13T10:21:00.000Z',
        error: null,
        progress: REPORT,
        clips: [
          { n: 1, seconds: 74.2, bytes: 31_457_280, checks: [] },
          { n: 3, seconds: 88, bytes: 40_000_000, checks: ['loudness-off'] },
        ],
        dropped: [{ n: 2, stage: 'inspect', why: 'black-picture' }],
      },
    });
  });

  it('takes a run that failed with its plain error', async () => {
    respond(() => json({ ...runningView, status: 'failed', finishedAt: '2026-11-13T10:02:00.000Z', error: 'fetch-info: video-unavailable' }));
    const res = await askAboutRun(door, '42');
    expect(res.ok && res.value).toMatchObject({ status: 'failed', error: 'fetch-info: video-unavailable' });
  });

  it('reads a progress it cannot read as none, and keeps the rest', async () => {
    respond(() => json({ ...runningView, progress: { seq: 'seven', stages: 'all of them' } }));
    const res = await askAboutRun(door, '42');
    expect(res.ok && res.value).toMatchObject({ status: 'running', progress: null });
  });

  it('refuses an answer whose list is past its ceiling before it reads a single element', async () => {
    respond(() => json({ ...succeededView, result: { clips: Array.from({ length: MAX_LIST_ITEMS + 1 }, () => 0), dropped: [] } }));
    const res = await askAboutRun(door, '42');
    expect(res).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    // refused for its length, not for its first element
    expect(!res.ok && res.error.kind === 'malformed' && res.error.detail).toContain(String(MAX_LIST_ITEMS));
  });

  it('refuses a status the media service never says, and a clip a run could not have made', async () => {
    respond(() => json({ ...runningView, status: 'paused' }));
    expect(await askAboutRun(door, '42')).toMatchObject({ ok: false, error: { kind: 'malformed' } });

    respond(() => json({ ...succeededView, result: { clips: [{ n: 12, seconds: 1, bytes: 1, checks: [] }] } }));
    expect(await askAboutRun(door, '42')).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('asks nothing for a run id the engine never gives, and answers a run it does not know as a 404', async () => {
    respond(() => json({ error: 'not-found' }, 404));
    expect((await askAboutRun(door, '../42')).ok).toBe(false);
    expect(calls).toHaveLength(0);

    expect(await askAboutRun(door, '42')).toMatchObject({ ok: false, error: { kind: 'rejected', status: 404 } });
  });
});

describe('askForClip', () => {
  const file = (body: BodyInit | null, headers: Record<string, string>, status = 200): Response => new Response(body, { status, headers });

  it('knocks on the clip door with a token, follows no redirect, and gives the engine a time limit', async () => {
    respond(() => file(new Uint8Array([1, 2, 3]), { 'content-type': 'video/mp4', 'content-length': '3' }));
    const res = await askForClip(door, '42', 'clip-2.mp4');

    expect(calls[0]?.url).toBe(doorUrl('Clip asked for'));
    expect(calls[0]?.init?.method).toBe('POST');
    expect(bodyOf(calls[0])).toEqual({ runId: '42', name: 'clip-2.mp4' });
    expect(tokenOf(calls[0]).sub).toBe('clip');
    expectNoKey(calls[0]);
    expect(calls[0]?.init?.redirect).toBe('manual');
    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    expect(res.ok && res.value.length).toBe(3);
    if (res.ok) expect(new Uint8Array(await new Response(res.value.body).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('hands the clip on as it streams, without waiting for its end', async () => {
    let cancelled = false;
    const open = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([7, 7, 7]));
      },
      cancel() {
        cancelled = true;
      },
    });
    respond(() => file(open, { 'content-type': 'video/mp4', 'content-length': '50000000' }));
    const res = await askForClip(door, '42', 'clip-1.mp4');

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.length).toBe(50_000_000);
    const reader = res.value.body.getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([7, 7, 7]));
    await reader.cancel();
    expect(cancelled).toBe(true);
  });

  it('takes the poster as a picture, whatever parameters its type carries', async () => {
    respond(() => file(new Uint8Array([255, 216]), { 'content-type': 'Image/JPEG; charset=binary' }));
    expect((await askForClip(door, '42', 'clip-1.jpg')).ok).toBe(true);
  });

  it('refuses a file of another type than its name says, and lets go of its body', async () => {
    let cancelled = false;
    const page = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<script>alert(1)</script>'));
      },
      cancel() {
        cancelled = true;
      },
    });
    respond(() => file(page, { 'content-type': 'text/html' }));
    expect(await askForClip(door, '42', 'clip-1.mp4')).toEqual({
      ok: false,
      error: { kind: 'malformed', detail: 'The engine answered text/html for a video/mp4 file.' },
    });
    expect(cancelled).toBe(true);
  });

  it('refuses a file whose length is past the largest a clip may be, before a byte of it passes', async () => {
    let cancelled = false;
    const huge = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    respond(() => file(huge, { 'content-type': 'video/mp4', 'content-length': String(MAX_CLIP_BYTES + 1) }));
    expect(await askForClip(door, '42', 'clip-1.mp4')).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(cancelled).toBe(true);
  });

  it('stops a file whose length the engine did not say the moment it passes the largest a clip may be', async () => {
    const megabyte = new Uint8Array(1024 * 1024);
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(megabyte);
      },
    });
    respond(() => file(endless, { 'content-type': 'video/mp4' }));
    const res = await askForClip(door, '42', 'clip-1.mp4');
    expect(res.ok && res.value.length).toBeNull();
    if (!res.ok) return;

    const reader = res.value.body.getReader();
    let received = 0;
    // bounded, so a stream that is never stopped fails this test instead of reading for ever
    const drained = (async (): Promise<string> => {
      for (let reads = 0; reads < 2 * (MAX_CLIP_BYTES / megabyte.byteLength); reads += 1) {
        const { done, value } = await reader.read();
        if (done) return 'ended';
        received += value.byteLength;
      }
      return 'never stopped';
    })();
    await expect(drained).rejects.toThrow(/more than/);
    expect(received).toBe(MAX_CLIP_BYTES);
  });

  it('answers a clip the engine did not find, a refused token and a redirect as values', async () => {
    respond(() => json({ error: 'not-found' }, 404));
    expect(await askForClip(door, '42', 'clip-4.mp4')).toEqual({ ok: false, error: { kind: 'rejected', status: 404, detail: '{"error":"not-found"}' } });

    respond(() => json({ message: 'Authorization data is wrong!' }, 403));
    expect(await askForClip(door, '42', 'clip-4.mp4')).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'Authorization data is wrong!' } });

    respond(() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.com/' } }));
    expect(await askForClip(door, '42', 'clip-4.mp4')).toMatchObject({ ok: false, error: { kind: 'rejected', status: 302 } });
  });

  it('asks for nothing but a clip or a poster of a run', async () => {
    respond(() => file(new Uint8Array([1]), { 'content-type': 'video/mp4' }));
    for (const [run, name] of [
      ['42', 'clip-0.mp4'],
      ['42', 'clip-10.mp4'],
      ['42', 'clip-1.mkv'],
      ['42', 'run.json'],
      ['42', '../clip-1.mp4'],
      ['4 2', 'clip-1.mp4'],
    ] as const) {
      expect((await askForClip(door, run, name)).ok).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });

  it('gives the engine a minute to begin its answer', async () => {
    vi.useFakeTimers();
    let knocked: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      knocked = resolve;
    });
    vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => {
      knocked();
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')));
      });
    });
    const STILL_WAITING = 'still waiting';
    const pending = askForClip(door, '42', 'clip-1.mp4');
    await reached;
    await vi.advanceTimersByTimeAsync(59_000);
    expect(await Promise.race([pending, Promise.resolve(STILL_WAITING)])).toBe(STILL_WAITING);
    await vi.advanceTimersByTimeAsync(1_000);
    // settled by the minute itself: a limit that never fires fails here at once, not by the test's own timeout
    expect(await Promise.race([pending, Promise.resolve(STILL_WAITING)])).toEqual({
      ok: false,
      error: { kind: 'unreachable', detail: 'The engine did not answer within 60 s.' },
    });
  });

  it('lifts that limit once the answer begins: a clip that takes longer to arrive is not cut at a minute', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => {
      // as a real fetch does, a request that is aborted also stops the body it was streaming
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1]));
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('This operation was aborted', 'AbortError')));
        },
      });
      return Promise.resolve(new Response(body, { headers: { 'content-type': 'video/mp4', 'content-length': '2' } }));
    });
    const res = await askForClip(door, '42', 'clip-1.mp4');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect((await res.value.body.getReader().read()).value).toEqual(new Uint8Array([1]));
  });
});

describe('clipTypeOf', () => {
  it('names a clip a video and its poster a picture, and nothing else', () => {
    expect(clipTypeOf('clip-1.mp4')).toBe('video/mp4');
    expect(clipTypeOf('clip-9.jpg')).toBe('image/jpeg');
    for (const name of ['clip-0.mp4', 'clip-10.jpg', 'clip-1.MP4', 'clip-1.mp4 ', 'clip-1.jpeg', 'poster.jpg', '']) {
      expect(clipTypeOf(name)).toBeNull();
    }
  });
});

describe('the doors, as the two workflow documents open them', () => {
  const fromRepo = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');
  const doors = [...runDocument.nodes, ...filesDocument.nodes].filter((n) => n.type === 'n8n-nodes-base.webhook');

  it('are the three paths the calls knock on, each opened only with the run key credential', () => {
    expect(doors.map((n) => (n.parameters as { path?: string }).path)).toEqual(['uwu/content-repost', 'uwu/content-repost/run', 'uwu/content-repost/clip']);
    for (const node of doors) {
      expect((node as { credentials?: unknown }).credentials).toEqual({ jwtAuth: { id: RUN_KEY_CREDENTIAL_ID, name: 'UwU run key' } });
    }
  });

  it('belong to the run workflow the install names, as the add-on imports it', () => {
    expect(runDocument.name).toBe(RUN_WORKFLOW_NAME);
    expect(fromRepo('addons/media/install/install.sh')).toMatch(new RegExp(`^WORKFLOW_ID=${RUN_WORKFLOW_ID}\\r?$`, 'm'));
    expect(fromRepo('addons/media/uwu_media/runs.py')).toContain("OUT_FILE = re.compile(r'clip-[1-9]\\.(?:mp4|jpg)')");
  });
});

import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_LIST_ITEMS } from '@/lib/engines/limits';
import { translatorFor } from '@/lib/i18n';
import { INSIDE_ADDRESS_CODE } from '@/lib/net/private-address';

import {
  askAboutRun,
  askForClip,
  askToBurn,
  askToCancel,
  askToStart,
  clipTypeOf,
  hasRunWorkflow,
  MAX_CLIP_BYTES,
  RUN_KEY_CREDENTIAL_ID,
  RUN_WORKFLOW_ID,
  RUN_WORKFLOW_NAME,
  setRunKey,
} from './engine';
import runDocument from './n8n-workflow.json';
import { CLIPS_QUALITIES } from './quality';
import { startKey } from './start-key';

/**
 * The template's calls to the engine, at their boundary: a fake `fetch` plays the engine, and each assertion
 * is a promise the calls make. The API key goes only to the engine's API, never to a door; a door gets a token
 * signed with the run key that expires in a minute; an answer is kept only as far as a schema with ceilings
 * names it; and a clip is handed on as a stream, its type and length checked before a byte of it passes.
 */

/** The real clock, kept before any test fakes it. */
const realSetTimeout = globalThis.setTimeout;

const BASE = 'https://n8n.shop.example.com';
const RUN_KEY = 'b'.repeat(64);
const door = { baseUrl: BASE, runKey: RUN_KEY };
const creds = { baseUrl: BASE, apiKey: 'the-shop-key' }; // made up, short so the secret gate does not take it for a key
const VIDEO = 'dQw4w9WgXcQ';
/** The key a start goes under: any one the media service takes. */
const KEY = startKey('a test');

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
  const node = runDocument.nodes.find((n) => n.name === nodeName);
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

describe('hasRunWorkflow', () => {
  it('asks n8n’s API for the run workflow by the id the add-on imports it under, with the API key, following no redirect', async () => {
    respond(() => json({ id: RUN_WORKFLOW_ID, name: RUN_WORKFLOW_NAME, active: true, nodes: [], connections: {} }));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: true, value: true });

    expect(calls).toHaveLength(1);
    // sample data pinned to a step is the customer's, and is not even asked for
    expect(calls[0]?.url).toBe(`${BASE}/api/v1/workflows/uwuContentRepost?excludePinnedData=true`);
    expect(calls[0]?.init?.method).toBe('GET');
    expect(headersOf(calls[0])['X-N8N-API-KEY']).toBe(creds.apiKey);
    expect(calls[0]?.init?.redirect).toBe('manual');
  });

  it('answers an engine without it as an answer, never as a failure', async () => {
    respond(() => json({ message: 'Not Found' }, 404));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: true, value: false });
    expect(calls).toHaveLength(1);
  });

  it('asks an n8n that does not know the pinned-data parameter once more without it', async () => {
    respond((url) => (url.includes('?') ? json({ message: 'request/query must NOT have additional properties' }, 400) : json({ id: RUN_WORKFLOW_ID })));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: true, value: true });

    expect(calls.map((call) => call.url)).toEqual([
      `${BASE}/api/v1/workflows/uwuContentRepost?excludePinnedData=true`,
      `${BASE}/api/v1/workflows/uwuContentRepost`,
    ]);
    for (const call of calls) expect(headersOf(call)['X-N8N-API-KEY']).toBe(creds.apiKey);

    // a 400 both times is the engine's refusal, said as it is and not asked a third time
    calls = [];
    respond(() => json({ message: 'bad request' }, 400));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: false, error: { kind: 'rejected', status: 400, detail: 'bad request' } });
    expect(calls).toHaveLength(2);
  });

  it('reads nothing of the workflow but its id, and takes an answer about another one for none', async () => {
    // lists of any length and shape pass unread: the schema names no list, so no ceiling is needed
    respond(() => json({ id: RUN_WORKFLOW_ID, nodes: Array.from({ length: 5_000 }, () => 'x'), tags: 7, pinData: { a: [1] } }));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: true, value: true });

    respond(() => json({ id: 'someOtherWorkflow' }));
    expect(await hasRunWorkflow(creds)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('answers an engine that cannot be asked as its failure', async () => {
    respond(() => json({ message: 'unauthorized' }, 401));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: false, error: { kind: 'unauthorized' } });

    respond(() => json({ message: 'Forbidden: missing scope workflow:read' }, 403));
    expect(await hasRunWorkflow(creds)).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'Forbidden: missing scope workflow:read' } });
  });

  it('keeps the path an engine is served under, and sends nothing to an address that is not http(s)', async () => {
    respond(() => json({ id: RUN_WORKFLOW_ID }));
    await hasRunWorkflow({ ...creds, baseUrl: 'https://shop.example.com/n8n/' });
    expect(calls[0]?.url).toBe('https://shop.example.com/n8n/api/v1/workflows/uwuContentRepost?excludePinnedData=true');

    expect((await hasRunWorkflow({ ...creds, baseUrl: 'ftp://n8n.shop.example.com' })).ok).toBe(false);
    expect(calls).toHaveLength(1);
  });
});

describe('askToStart', () => {
  /** What a start is told when the person changed nothing: the sharpest picture, three clips. */
  const MAX = { quality: 'max', count: 3 } as const;

  it('knocks on the start door with a token for a run, and sends the video’s own address, never a key', async () => {
    respond(() => json({ runId: '42', status: 'queued', stages: ['fetch-info', 'pick', 'store'] }, 202));
    expect(await askToStart(door, KEY, VIDEO, MAX)).toEqual({ ok: true, value: { runId: '42' } });

    expect(calls[0]?.url).toBe(doorUrl('Run requested'));
    expect(calls[0]?.init?.method).toBe('POST');
    expect(bodyOf(calls[0])).toEqual({ kind: 'clips', input: { link: `https://www.youtube.com/watch?v=${VIDEO}`, quality: 'max', count: 3, start: KEY } });
    expect(tokenOf(calls[0]).sub).toBe('run');
    expectNoKey(calls[0]);
  });

  it('says which picture the run is to fetch and how many clips to make, in the media service’s own words', async () => {
    respond(() => json({ runId: '42' }, 202));
    await askToStart(door, KEY, VIDEO, { quality: 'fast', count: 2 });
    expect(bodyOf(calls[0])).toMatchObject({ input: { quality: 'fast', count: 2 } });
    // the words the service reads a run's quality by (`kinds/clips.py`)
    const kind = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/kinds/clips.py', import.meta.url)), 'utf8');
    expect(kind).toContain("QUALITY_LINES = {'max': 2160, 'fast': 1440, 'fhd': 1080}");
    expect(CLIPS_QUALITIES).toEqual(['max', 'fast', 'fhd']);
  });

  it('names a stories run’s format and style in the media service’s own words, and a clips run neither', async () => {
    respond(() => json({ runId: '42' }, 202));
    await askToStart(door, KEY, VIDEO, { format: 'stories', style: 'passage', quality: 'max', count: 8 });
    expect(bodyOf(calls[0])).toEqual({
      kind: 'clips',
      input: { link: `https://www.youtube.com/watch?v=${VIDEO}`, quality: 'max', count: 8, format: 'stories', style: 'passage', start: KEY },
    });
    // a clips run is told what it was told before stories existed, so an older service reads it as it always did
    await askToStart(door, KEY, VIDEO, MAX);
    expect(Object.keys((bodyOf(calls[1]) as { input: object }).input)).toEqual(['link', 'quality', 'count', 'start']);
  });

  it('asks for clips as long as the run was told, in the media service’s own word, and for no length when it was not (ADR-165)', async () => {
    respond(() => json({ runId: '42' }, 202));
    await askToStart(door, KEY, VIDEO, { quality: 'fhd', count: 5, seconds: 180 });
    expect(bodyOf(calls[0])).toEqual({ kind: 'clips', input: { link: `https://www.youtube.com/watch?v=${VIDEO}`, quality: 'fhd', count: 5, seconds: 180, start: KEY } });
    // the word the service reads a run's length by (`kinds/clips.py`, `_seconds`)
    const kind = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/kinds/clips.py', import.meta.url)), 'utf8');
    expect(kind).toContain("value = given.get('seconds')");
    await askToStart(door, KEY, VIDEO, MAX);
    expect(Object.keys((bodyOf(calls[1]) as { input: object }).input)).toEqual(['link', 'quality', 'count', 'start']);
  });

  it('hands a run the model\'s gateway and its pass beside its input, never inside what the media service reads (ADR-166)', async () => {
    respond(() => json({ runId: '42' }, 202));
    const model = { url: 'https://dashboard.example.com/api/engine-model', pass: 'v2.k.iv.tag.data' };
    await askToStart(door, KEY, VIDEO, MAX, { model });
    expect(bodyOf(calls[0])).toEqual({ kind: 'clips', input: { link: `https://www.youtube.com/watch?v=${VIDEO}`, quality: 'max', count: 3, start: KEY }, model });
    expectNoKey(calls[0]);
    // a run handed no model is told exactly what it was told before
    await askToStart(door, KEY, VIDEO, MAX, {});
    expect(Object.keys(bodyOf(calls[1]) as object)).toEqual(['kind', 'input']);
  });

  it('tells a run that waits for its owner’s file so, with only the two numbers its file is held to (ADR-173)', async () => {
    respond(() => json({ runId: '42' }, 202));
    const owner = {
      videoId: VIDEO,
      channelId: 'UC' + 'a'.repeat(22),
      fileName: 'episode-12.mp4',
      fileSizeBytes: 1_234_567,
      durationMs: null,
      publishedAt: '2026-12-01T10:00:00.000Z',
      privacyStatus: 'public',
    } as const;
    await askToStart(door, KEY, VIDEO, MAX, { owner });
    expect(bodyOf(calls[0])).toEqual({
      kind: 'clips',
      input: { link: `https://www.youtube.com/watch?v=${VIDEO}`, quality: 'max', count: 3, source: 'owner-file', owner: { fileSizeBytes: 1_234_567, durationMs: null }, start: KEY },
    });
    // the words the media service reads the record by (`clips/verify.py`)
    const verify = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/clips/verify.py', import.meta.url)), 'utf8');
    expect(verify).toContain("given.get('owner')");
    expect(verify).toContain("'fileSizeBytes'");
    expect(verify).toContain("'durationMs'");
  });

  it('sends a length taken from the listing as the same two numbers, never where it came from', async () => {
    respond(() => json({ runId: '42' }, 202));
    const owner = {
      videoId: VIDEO,
      channelId: 'UC' + 'a'.repeat(22),
      fileName: 'talk.mp4',
      fileSizeBytes: 557_527_145,
      durationMs: 2_777_000,
      durationSource: 'contentDetails',
      publishedAt: '2026-12-01T10:00:00.000Z',
      privacyStatus: 'public',
    } as const;
    await askToStart(door, KEY, VIDEO, MAX, { owner });
    expect((bodyOf(calls[0]) as { input: { owner: unknown } }).input.owner).toStrictEqual({ fileSizeBytes: 557_527_145, durationMs: 2_777_000 });
  });

  it('names the video whose file the server already holds, and only for a run on its owner’s file', async () => {
    respond(() => json({ runId: '42' }, 202));
    const owner = {
      videoId: VIDEO,
      channelId: 'UC' + 'a'.repeat(22),
      fileName: '',
      fileSizeBytes: 10,
      durationMs: 1_000,
      publishedAt: '2026-12-01T10:00:00.000Z',
      privacyStatus: 'public',
    } as const;
    const inputOf = (call: (typeof calls)[number] | undefined) => (bodyOf(call) as { input: Record<string, unknown> }).input;
    await askToStart(door, KEY, VIDEO, MAX, { owner, ready: 'sampleVideo' });
    expect(inputOf(calls[0])).toMatchObject({ source: 'owner-file', ready: 'sampleVideo' });
    await askToStart(door, KEY, VIDEO, MAX, { owner });
    await askToStart(door, KEY, VIDEO, MAX, { ready: 'sampleVideo' });
    for (const call of calls.slice(1)) expect(inputOf(call)).not.toHaveProperty('ready');
    expect(calls).toHaveLength(3);
  });

  it('says where a file Google hands over is asked for, only for a run on its owner’s file, and never the file’s own address', async () => {
    respond(() => json({ runId: '42' }, 202));
    const owner = {
      videoId: VIDEO, channelId: 'UC' + 'a'.repeat(22), fileName: '', fileSizeBytes: 10, durationMs: 1_000, publishedAt: '2026-12-01T10:00:00.000Z', privacyStatus: 'public',
    } as const;
    const inputOf = (call: (typeof calls)[number] | undefined) => (bodyOf(call) as { input: Record<string, unknown> }).input;
    // in the input itself, since the media service is never told of the model
    const model = { url: 'https://dashboard.example.com/api/engine-model', pass: 'sealed' };
    await askToStart(door, KEY, VIDEO, MAX, { owner, model, fromGoogle: true });
    expect(inputOf(calls[0])).toMatchObject({ source: 'owner-file', export: model });
    await askToStart(door, KEY, VIDEO, MAX, { owner, model });
    await askToStart(door, KEY, VIDEO, MAX, { owner, fromGoogle: true });
    await askToStart(door, KEY, VIDEO, MAX, { model, fromGoogle: true });
    for (const call of calls.slice(1)) expect(inputOf(call)).not.toHaveProperty('export');
  });

  it('reads the engine’s execution id as text, and refuses one the media service would not take', async () => {
    respond(() => json({ runId: 1234 }, 202));
    expect(await askToStart(door, KEY, VIDEO, MAX)).toEqual({ ok: true, value: { runId: '1234' } });

    respond(() => json({ runId: '../1234' }, 202));
    expect((await askToStart(door, KEY, VIDEO, MAX)).ok).toBe(false);
    respond(() => json({ status: 'queued' }, 202));
    expect((await askToStart(door, KEY, VIDEO, MAX)).ok).toBe(false);
  });

  it('sends nothing for an id that is not a video’s', async () => {
    respond(() => json({ runId: '42' }, 202));
    for (const id of ['dQw4w9WgXc', 'dQw4w9WgXc&', `${VIDEO}&list=x`, '']) {
      expect((await askToStart(door, KEY, id, MAX)).ok).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });

  it('answers a refused token and a missing door as values', async () => {
    respond(() => json({ message: 'Authorization data is wrong!' }, 403));
    expect(await askToStart(door, KEY, VIDEO, MAX)).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'Authorization data is wrong!' } });

    respond(() => json({ message: 'The requested webhook "POST uwu/content-repost" is not registered.' }, 404));
    expect(await askToStart(door, KEY, VIDEO, MAX)).toMatchObject({ ok: false, error: { kind: 'rejected', status: 404 } });
  });
});

describe('askToBurn', () => {
  const LINES = [
    { n: 1, hook: 'ساب شغله في يوم واحد', destination: 'التكملة في الجاية' },
    { n: 2, hook: '', destination: 'الحلقة كاملة بالقناة' },
  ];

  it('knocks on the start door for a hooks run of a stories run, with a token for a run and no key', async () => {
    respond(() => json({ runId: '43' }, 202));
    expect(await askToBurn(door, KEY, '42', LINES)).toEqual({ ok: true, value: { runId: '43' } });
    expect(calls[0]?.url).toBe(doorUrl('Run requested'));
    expect(bodyOf(calls[0])).toEqual({ kind: 'hooks', input: { of: '42', lines: LINES, start: KEY } });
    expect(tokenOf(calls[0]).sub).toBe('run');
    expectNoKey(calls[0]);
    // the run workflow hands a request's kind on as it came, and the input of any run but a clips run too (a clips
    // run's is laid over the engine's own recipe, ADR-165): no step of it changes for a new kind
    const start = runDocument.nodes.find((node) => node.name === 'Open the run');
    const request = "$('Run requested').first().json.body";
    expect(JSON.stringify(start?.parameters)).toContain(`kind: ${request}.kind`);
    expect(JSON.stringify(start?.parameters)).toContain(`: ${request}.input ?? {}, stepped:`);
  });

  it('sends nothing for a run id the media service would not take, nor for no line at all', async () => {
    respond(() => json({ runId: '43' }, 202));
    expect((await askToBurn(door, KEY, '../42', LINES)).ok).toBe(false);
    expect((await askToBurn(door, KEY, '42', [])).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

/** Both kinds of start, each under one key: what becomes of an answer that was lost is one rule for the two (ADR-202). */
describe.each([
  ['a run', () => askToStart(door, KEY, VIDEO, { quality: 'max', count: 3 })],
  ['a burn', () => askToBurn(door, KEY, '42', [{ n: 1, hook: '', destination: 'الحلقة كاملة بالقناة' }])],
] as const)('%s whose start was not answered', (_kind, start) => {
  const startDoor = doorUrl('Run requested');
  const runDoor = doorUrl('Run asked about');
  /** The start door answers `started` (null is a connection that dropped), and the run door `asked` about the key. */
  const engineSays = (started: Response | null, asked: Response): void =>
    respond((url) => {
      if (url !== startDoor) return asked.clone();
      if (!started) throw new TypeError('fetch failed');
      return started.clone();
    });

  it.each([
    ['the connection dropped', null],
    ['the engine broke on it', json({ message: 'Error in workflow' }, 500)],
    ['the answer could not be read', json({ status: 'queued' }, 202)],
  ])('is the run its key began, when %s', async (_why, started) => {
    engineSays(started, json({ ...runningView, runId: '77' }));
    expect(await start()).toEqual({ ok: true, value: { runId: '77' } });
    // sent once, then asked about by its key, with a token to look and no key of ours
    expect(calls.map((call) => call.url)).toEqual([startDoor, runDoor]);
    expect(bodyOf(calls[1])).toEqual({ runId: KEY });
    expect(tokenOf(calls[1]).sub).toBe('view');
    expectNoKey(calls[1]);
  });

  it('is the run an earlier start under its key began, when the service refuses a second', async () => {
    engineSays(json({ error: 'already-started' }, 409), json({ ...runningView, runId: '77' }));
    expect(await start()).toEqual({ ok: true, value: { runId: '77' } });
  });

  it('is still the failure it was when no run is known under the key: nothing began, or the service is older than keys', async () => {
    engineSays(json({ message: 'Error in workflow' }, 500), json({ error: 'not-found' }, 404));
    expect(await start()).toMatchObject({ ok: false, error: { kind: 'rejected', status: 500 } });
  });

  it('is still the failure it was when the key cannot be asked about either', async () => {
    engineSays(json({ message: 'Error in workflow' }, 500), json({ message: 'down' }, 503));
    expect(await start()).toMatchObject({ ok: false, error: { kind: 'rejected', status: 500 } });
  });

  it('may be tried again when a run is under the key and cannot be asked about', async () => {
    engineSays(json({ error: 'already-started' }, 409), json({ message: 'down' }, 503));
    expect(await start()).toMatchObject({ ok: false, error: { kind: 'rejected', status: 503 } });
  });

  it('is the refusal it was when the run under its key has gone meanwhile, never a door that is not there', async () => {
    engineSays(json({ error: 'already-started' }, 409), json({ error: 'not-found' }, 404));
    expect(await start()).toMatchObject({ ok: false, error: { kind: 'rejected', status: 409 } });
  });

  it('asks nothing more of an engine that took nothing', async () => {
    engineSays(json({ message: 'Authorization data is wrong!' }, 403), json({ ...runningView, runId: '77' }));
    expect(await start()).toMatchObject({ ok: false, error: { kind: 'forbidden' } });
    expect(calls).toHaveLength(1);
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

  it('reads that a run is being stopped, and says nothing of it for one that is not', async () => {
    respond(() => json({ ...runningView, stopping: true }));
    expect(await askAboutRun(door, '42')).toMatchObject({ ok: true, value: { status: 'running', stopping: true } });
    for (const stopping of [false, 'yes', undefined]) {
      respond(() => json({ ...runningView, stopping }));
      const view = await askAboutRun(door, '42');
      expect(view.ok && 'stopping' in view.value).toBe(false);
    }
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
          { n: 1, seconds: 74.2, bytes: 31_457_280, checks: [], preview: false },
          { n: 3, seconds: 88, bytes: 40_000_000, checks: ['loudness-off'], preview: false },
        ],
        dropped: [{ n: 2, stage: 'inspect', why: 'black-picture' }],
      },
    });
  });

  it('says which clips had their hook line drawn in their own render, and nothing of the rest (ADR-166)', async () => {
    const clips = (succeededView.result as { clips: Record<string, unknown>[] }).clips;
    respond(() => json({ ...succeededView, result: { ...succeededView.result, clips: [{ ...clips[0], hook: true }, { ...clips[1], hook: false }] } }));
    const res = await askAboutRun(door, '42');
    expect(res.ok ? res.value.clips.map((clip) => clip.hooked) : null).toEqual([true, undefined]);
  });

  it('says what a finished run made, and nothing when its service does not say or says a word this build does not know', async () => {
    respond(() => json({ ...succeededView, result: { ...succeededView.result, format: 'stories' } }));
    expect(await askAboutRun(door, '42')).toMatchObject({ ok: true, value: { format: 'stories' } });
    for (const result of [succeededView.result, { ...succeededView.result, format: 'reels' }]) {
      respond(() => json({ ...succeededView, result }));
      const view = await askAboutRun(door, '42');
      expect(view.ok && 'format' in view.value).toBe(false);
    }
  });

  it('says a clip has a small copy to watch only when the run names that clip’s own', async () => {
    const clip = { seconds: 70, bytes: 60_000_000, checks: [] };
    respond(() =>
      json({
        ...succeededView,
        result: {
          clips: [
            { ...clip, n: 1, preview: 'clip-1-preview.mp4' },
            { ...clip, n: 2, preview: null },
            { ...clip, n: 3, preview: 'clip-1-preview.mp4' },
            { ...clip, n: 4, preview: '../clip-4-preview.mp4' },
          ],
        },
      }),
    );
    const res = await askAboutRun(door, '42');
    expect(res.ok && res.value.clips.map((c) => c.preview)).toEqual([true, false, false, false]);
    // the name itself is never kept
    expect(JSON.stringify(res)).not.toContain('preview.mp4');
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

describe('askToCancel', () => {
  it('asks the cancel door to stop the run, with a token that says what it is for', async () => {
    respond(() => json({ runId: '42', status: 'stopping' }, 202));
    expect(await askToCancel(door, '42')).toEqual({ ok: true, value: 'stopping' });
    expect(calls[0]?.url).toBe(doorUrl('Cancel asked for'));
    expect(bodyOf(calls[0])).toEqual({ runId: '42' });
    expect(tokenOf(calls[0]).sub).toBe('cancel');
    expectNoKey(calls[0]);
  });

  it.each([
    ['a run that was still waiting is cancelled at once', 200, { runId: '42', status: 'cancelled' }, 'cancelled'],
    ['a run that finished in the same moment has ended', 200, { runId: '42', status: 'succeeded' }, 'ended'],
    ['a run that had ended before is not cancelled', 409, { error: 'ended' }, 'ended'],
    ['a run the engine never held is unknown', 404, { error: 'not-found' }, 'unknown'],
    ['an engine whose workflow has no such door needs its update', 404, { code: 404, message: 'The requested webhook "POST uwu/content-repost/cancel" is not registered.' }, 'no-door'],
  ])('%s', async (_says, status, body, word) => {
    respond(() => json(body, status));
    expect(await askToCancel(door, '42')).toEqual({ ok: true, value: word });
  });

  it('keeps every other refusal as the engine gave it, so nobody is told that a run stopped', async () => {
    respond(() => json({ error: 'unavailable' }, 503));
    expect(await askToCancel(door, '42')).toMatchObject({ ok: false, error: { kind: 'rejected', status: 503 } });
  });

  it('asks nothing for an id the engine never gives', async () => {
    respond(() => json({}));
    expect(await askToCancel(door, '../42')).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(calls).toHaveLength(0);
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

  it('lets through the longest clip the media service can make at its ceiling, burned or not', () => {
    // the service's own numbers: a clip lasts `LONGEST_SECONDS` at most (`kinds/clips.py`), its picture is held under
    // `-maxrate` with a `-bufsize` it may spend up front (`clips/render.py`), and a hook's burn keeps a ceiling of its
    // own (`clips/hook.py`); raising either past this limit would leave a finished clip that no page can open
    const media = (path: string): string =>
      readFileSync(fileURLToPath(new URL(`../../../../../addons/media/uwu_media/${path}`, import.meta.url)), 'utf8');
    const encode = /^ENCODE = \[[^\]]*'-maxrate', '(\d+)M', '-bufsize', '(\d+)M'[^\]]*'-b:a', '(\d+)k'/m.exec(media('clips/render.py'));
    const burn = /^BURN_QUALITY = \{'-crf': '\d+', '-maxrate': '(\d+)M', '-bufsize': '(\d+)M'\}$/m.exec(media('clips/hook.py'));
    const longest = /^SHORTEST_SECONDS, LONGEST_SECONDS = [\d.]+, ([\d.]+)$/m.exec(media('kinds/clips.py'));
    if (!encode || !burn || !longest) throw new Error('the media service no longer names its ceiling or its longest clip as this test reads them');

    const seconds = Number(longest[1]);
    const sound = (Number(encode[3]) * 1e3 * seconds) / 8;
    const containerShare = 1.02; // an MP4's own boxes, generously
    for (const [maxrate, bufsize] of [[encode[1], encode[2]], [burn[1], burn[2]]]) {
      const picture = (Number(maxrate) * 1e6 * seconds + Number(bufsize) * 1e6) / 8;
      expect((picture + sound) * containerShare).toBeLessThan(MAX_CLIP_BYTES);
    }
    // a run may ask for longer clips (ADR-165): each is then held under a lower ceiling, the most that keeps its
    // file inside the service's own limit (`render.ceiling`, whose test does the sums), and that limit is under ours
    const limit = /^CLIP_BYTES = (\d+) \* 1024 \* 1024$/m.exec(media('clips/render.py'));
    if (!limit) throw new Error('the media service no longer names what a clip may weigh as this test reads it');
    expect(Number(limit[1]) * 1024 * 1024 * containerShare).toBeLessThan(MAX_CLIP_BYTES);
    expect(media('clips/render.py')).toContain("'-map', '[vout]', '-map', '1:a', *encode(length)");
    expect(media('clips/hook.py')).toContain("'-map', '[vout]', '-map', '0:a', *burn_encode(length)");
  });

  it('is asked for small copies whose index comes first: the clips route reads a copy’s length off it (W-202)', () => {
    const media = (path: string): string =>
      readFileSync(fileURLToPath(new URL(`../../../../../addons/media/uwu_media/${path}`, import.meta.url)), 'utf8');
    expect(/^PREVIEW_ENCODE = \[[^\]]*'-movflags', '\+faststart'/m.test(media('clips/render.py'))).toBe(true);
    // both of the service's passes that write a small copy take that encode whole
    expect(media('clips/render.py')).toContain('*PREVIEW_ENCODE, str(preview)]');
    expect(media('clips/hook.py')).toContain('*PREVIEW_ENCODE, str(preview)]');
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

  it('says of a host that leads inside once it is connected to what the address check says', async () => {
    const inside = Object.assign(new Error('inside'), { code: INSIDE_ADDRESS_CODE });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', { cause: inside })));
    expect(await askForClip(door, '42', 'clip-1.mp4')).toEqual({ ok: false, error: { kind: 'refused', reason: 'resolvesPrivate' } });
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

  /** The real clock's next turn, whatever the fake one says: every promise already on its way has settled by then. */
  const nextTurn = (): Promise<void> => new Promise((resolve) => realSetTimeout(resolve, 0));

  /** What a promise has come to by the real clock's next turn: its value, the words it failed with, or that it still waits. */
  const STILL_WAITING = 'still waiting';
  async function settledNow<T>(pending: Promise<T>): Promise<T | string> {
    let outcome: T | string = STILL_WAITING;
    pending.then(
      (value) => {
        outcome = value;
      },
      (error: unknown) => {
        outcome = `failed: ${error instanceof Error ? error.message : String(error)}`;
      },
    );
    await nextTurn();
    return outcome;
  }

  it('gives a refusal ten seconds in all to say why, then lets go of it: one that never ends, and one that trickles', async () => {
    vi.useFakeTimers();
    const silent = (cancelled: () => void) => new ReadableStream<Uint8Array>({ cancel: cancelled });
    const trickling = (cancelled: () => void) =>
      new ReadableStream<Uint8Array>({
        // a space every four seconds: never quiet for long, never done
        pull: (controller) => new Promise<void>((resolve) => setTimeout(() => resolve(controller.enqueue(new Uint8Array([32]))), 4_000)),
        cancel: cancelled,
      });
    for (const body of [silent, trickling]) {
      let cancelled = false;
      let knocked: () => void = () => undefined;
      const reached = new Promise<void>((resolve) => {
        knocked = resolve;
      });
      vi.stubGlobal('fetch', () => {
        knocked();
        return Promise.resolve(new Response(body(() => (cancelled = true)), { status: 500 }));
      });
      const pending = askForClip(door, '42', 'clip-1.mp4');
      // the token is signed on the real clock first; once the engine is knocked on, its refusal is being read
      await reached;
      await nextTurn();
      await vi.advanceTimersByTimeAsync(9_000);
      expect(await settledNow(pending)).toBe(STILL_WAITING);
      await vi.advanceTimersByTimeAsync(1_000);
      // settled by the limit itself, with the status the engine gave and none of its words
      expect(await settledNow(pending)).toEqual({ ok: false, error: { kind: 'rejected', status: 500, detail: '' } });
      expect(cancelled).toBe(true);
    }
  });

  it('stops a clip whose engine sends nothing for a minute while it is read, with its length declared or not, and lets go of it', async () => {
    vi.useFakeTimers();
    const lengths: Record<string, string>[] = [{ 'content-type': 'video/mp4', 'content-length': '50000000' }, { 'content-type': 'video/mp4' }];
    for (const headers of lengths) {
      let cancelled = false;
      const quiet = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]));
        },
        cancel() {
          cancelled = true;
        },
      });
      respond(() => file(quiet, headers));
      const res = await askForClip(door, '42', 'clip-1.mp4');
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      const reader = res.value.body.getReader();
      expect((await reader.read()).value).toEqual(new Uint8Array([1, 2]));
      const next = reader.read();
      await vi.advanceTimersByTimeAsync(59_000);
      expect(await settledNow(next)).toBe(STILL_WAITING);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await settledNow(next)).toBe('failed: The engine sent nothing for 60 s.');
      expect(cancelled).toBe(true);
    }
  });

  it('never takes a reader that takes its time for an engine gone quiet: only a read that waits on the engine is timed', async () => {
    vi.useFakeTimers();
    const chunks = [new Uint8Array([1]), new Uint8Array([2]), new Uint8Array([3])];
    const ready = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks.shift();
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      },
    });
    respond(() => file(ready, { 'content-type': 'video/mp4' }));
    const res = await askForClip(door, '42', 'clip-1.mp4');
    if (!res.ok) throw new Error('the clip was refused');

    const reader = res.value.body.getReader();
    const received: number[] = [];
    for (;;) {
      // the person's side reads one piece every five minutes
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      const { done, value } = await reader.read();
      if (done) break;
      received.push(...value);
    }
    expect(received).toEqual([1, 2, 3]);
  });
});

describe('clipTypeOf', () => {
  it('names a clip and its small copy a video and its poster and thumbnail a picture, and nothing else', () => {
    expect(clipTypeOf('clip-1.mp4')).toBe('video/mp4');
    expect(clipTypeOf('clip-9.jpg')).toBe('image/jpeg');
    expect(clipTypeOf('clip-4-preview.mp4')).toBe('video/mp4');
    expect(clipTypeOf('clip-3-thumb.jpg')).toBe('image/jpeg');
    const refused = ['clip-0.mp4', 'clip-10.jpg', 'clip-1.MP4', 'clip-1.mp4 ', 'clip-1.jpeg', 'poster.jpg', '',
      'clip-1-preview.jpg', 'clip-0-preview.mp4', 'clip-1-preview', 'clip-1-preview.mp4x', 'clip-1-preview-preview.mp4', 'clip-1.mp4-preview.mp4',
      'clip-1-thumb.mp4', 'clip-0-thumb.jpg', 'clip-1-thumb.png', 'clip-1-scene.png', 'clip-1-frame.jpg', 'clip-1-sound.ogg'];
    for (const name of refused) {
      expect(clipTypeOf(name)).toBeNull();
    }
  });
});

describe('the doors, as the one workflow document opens them', () => {
  const fromRepo = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');
  const doors = runDocument.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook');

  it('are the paths the calls knock on, each opened only with the run key credential', () => {
    expect(doors.map((n) => (n.parameters as { path?: string }).path)).toEqual(['uwu/content-repost', 'uwu/content-repost/run', 'uwu/content-repost/clip',
      'uwu/content-repost/source', 'uwu/content-repost/source/state', 'uwu/content-repost/cancel']);
    // the owner's file comes through the two of its own (`source-door.ts`)
    const sourceDoor = fromRepo('app/src/lib/templates/content-repost/source-door.ts');
    for (const path of ["'/webhook/uwu/content-repost/source'", "'/webhook/uwu/content-repost/source/state'"]) expect(sourceDoor).toContain(path);
    for (const node of doors) {
      expect((node as { credentials?: unknown }).credentials).toEqual({ jwtAuth: { id: RUN_KEY_CREDENTIAL_ID, name: 'UwU run key' } });
    }
  });

  it('belong to the run workflow the install names, as the add-on imports it', () => {
    expect(runDocument.name).toBe(RUN_WORKFLOW_NAME);
    expect(fromRepo('addons/media/install/install.sh')).toMatch(new RegExp(`^WORKFLOW_ID=${RUN_WORKFLOW_ID}\\r?$`, 'm'));
    expect(fromRepo('addons/media/uwu_media/runs.py')).toContain("OUT_FILE = re.compile(r'clip-[1-9](?:\\.mp4|\\.jpg|-preview\\.mp4|-thumb\\.jpg)')");
  });

  it('is named to a person whose start door went quiet as n8n names it, in both languages', () => {
    // the sentence tells them which workflow to turn on in their engine: the name it has there, never an older one
    for (const locale of ['en', 'ar'] as const) {
      expect(translatorFor(locale)('clips.err.switchedOff')).toContain(RUN_WORKFLOW_NAME);
    }
  });
});

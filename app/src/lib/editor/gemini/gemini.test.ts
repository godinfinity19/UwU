import { describe, expect, it } from 'vitest';

import type { EditorAsk } from '../port';
import { isGeminiAddress } from './files';
import { geminiError, type Fetch } from './interactions';
import { checkGeminiKey, geminiEditor, geminiKeyShape } from './model';
import { GEMINI_MODELS } from './models';

// made up, and built from pieces: the secret gate reads a longer, random-looking literal as a real key
const KEY = ['AIza', 'made', 'up', 'for', 'the', 'tests', 'only', '0000'].join('-');
const UPLOAD_ADDRESS = 'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=abc';
const FILE = { name: 'files/abc123', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123' };

type Call = { readonly url: string; readonly method: string; readonly headers: Record<string, string>; readonly body: unknown };

/** A fetch that answers from a script, in order, and keeps what it was sent. */
function scriptedFetch(answers: readonly (Response | Error)[]): { readonly fetch: Fetch; readonly calls: Call[]; readonly waits: number[]; readonly wait: (ms: number) => Promise<void> } {
  const left = [...answers];
  const calls: Call[] = [];
  const waits: number[] = [];
  return {
    calls,
    waits,
    wait: async (ms) => {
      waits.push(ms);
    },
    fetch: async (url, init) => {
      const headers: Record<string, string> = {};
      new Headers(init.headers).forEach((value, name) => {
        headers[name] = value;
      });
      calls.push({ url, method: init.method ?? 'GET', headers, body: init.body });
      const next = left.shift();
      if (next === undefined) throw new Error(`the script ran out at call ${calls.length}: ${init.method} ${url}`);
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const answer = (value: unknown, model?: string): Response =>
  json({ id: 'v1_x', model, status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(value) }] }], usage: { total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 5 } });
const refusal = (code: string, status: number, message = 'no'): Response => json({ error: { code, message } }, status);

const ASK: EditorAsk = { role: 'review', instructions: 'be the second reader', parts: [{ kind: 'text', text: 'words' }], schema: { type: 'object' }, maxOutputTokens: 512 };
const WITH_CLIP: EditorAsk = { ...ASK, role: 'write', parts: [{ kind: 'text', text: 'context' }, { kind: 'clip', bytes: new Uint8Array([9, 8, 7, 6]) }] };
const sentBody = (call: Call | undefined): Record<string, unknown> => JSON.parse(String(call?.body)) as Record<string, unknown>;

describe('gemini adapter: one ask', () => {
  it('asks the Interactions API with the key in a header, nothing stored, and the room\'s schema', async () => {
    const net = scriptedFetch([answer({ ok: true }, 'gemini-3.5-flash-lite')]);
    const result = await geminiEditor(KEY, net).ask(ASK);
    expect(result.ok ? result.value : null).toEqual({ json: { ok: true }, model: 'gemini-3.5-flash-lite', usage: { input: 100, output: 25 } });
    const call = net.calls[0];
    expect(call?.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(call?.url).not.toContain(KEY);
    expect(call?.headers['x-goog-api-key']).toBe(KEY);
    expect(sentBody(call)).toMatchObject({
      model: GEMINI_MODELS.review[0],
      store: false,
      system_instruction: 'be the second reader',
      input: [{ type: 'text', text: 'words' }],
      response_format: { type: 'text', mime_type: 'application/json', schema: { type: 'object' } },
      generation_config: { max_output_tokens: 512 },
    });
    // Gemini 4 and 3.6+ ignore sampling settings: none is sent
    expect(JSON.stringify(sentBody(call))).not.toMatch(/temperature|top_p|top_k/);
  });

  it('reads an answer in the older `outputs` shape and one wrapped in a code fence', async () => {
    const outputs = json({ status: 'completed', outputs: [{ type: 'text', text: '```json\n{"ok":true}\n```' }] });
    const result = await geminiEditor(KEY, scriptedFetch([outputs])).ask(ASK);
    expect(result.ok ? result.value.json : null).toEqual({ ok: true });
  });

  it('refuses text that is not JSON, and an answer with no text', async () => {
    const prose = json({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Sure! Here you go' }] }] });
    const empty = json({ status: 'completed', steps: [] });
    for (const response of [prose, empty]) {
      const result = await geminiEditor(KEY, scriptedFetch([response])).ask(ASK);
      expect(result.ok ? null : result.error.kind).toBe('malformed');
    }
  });

  it('uploads a clip, lets the model hear it, and deletes it once the model has answered', async () => {
    const net = scriptedFetch([
      new Response(null, { status: 200, headers: { 'x-goog-upload-url': UPLOAD_ADDRESS } }),
      json({ file: { ...FILE, state: 'PROCESSING' } }),
      json({ ...FILE, state: 'ACTIVE' }),
      answer({ heard: true }),
      new Response(null, { status: 200 }),
    ]);
    const result = await geminiEditor(KEY, net).ask(WITH_CLIP);
    expect(result.ok).toBe(true);
    expect(net.calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'POST /upload/v1beta/files',
      'POST /upload/v1beta/files',
      'GET /v1beta/files/abc123',
      'POST /v1beta/interactions',
      'DELETE /v1beta/files/abc123',
    ]);
    expect(net.calls[0]?.headers['x-goog-upload-header-content-length']).toBe('4');
    // the upload address is its own credential: the key does not travel with the bytes
    expect(net.calls[1]?.headers['x-goog-api-key']).toBeUndefined();
    expect(net.calls[1]?.body).toBeInstanceOf(Uint8Array);
    expect(sentBody(net.calls[3]).input).toEqual([
      { type: 'text', text: 'context' },
      { type: 'video', uri: FILE.uri, mime_type: 'video/mp4' },
    ]);
    expect(sentBody(net.calls[3]).model).toBe(GEMINI_MODELS.write[0]);
  });

  it('deletes the clip even when the model refuses', async () => {
    const net = scriptedFetch([
      new Response(null, { status: 200, headers: { 'x-goog-upload-url': UPLOAD_ADDRESS } }),
      json({ file: { ...FILE, state: 'ACTIVE' } }),
      refusal('rate_limit_exceeded', 429),
      new Response(null, { status: 200 }),
    ]);
    const result = await geminiEditor(KEY, net).ask(WITH_CLIP);
    expect(result.ok ? null : result.error.kind).toBe('limit');
    expect(net.calls.at(-1)?.method).toBe('DELETE');
  });

  it('never sends a clip to an upload address that is not on Google\'s own host', async () => {
    const net = scriptedFetch([new Response(null, { status: 200, headers: { 'x-goog-upload-url': 'https://evil.example/upload?id=1' } })]);
    const result = await geminiEditor(KEY, net).ask(WITH_CLIP);
    expect(result.ok ? null : result.error.kind).toBe('malformed');
    expect(net.calls).toHaveLength(1);
  });

  it('gives up a clip Google could not process, and deletes it', async () => {
    const net = scriptedFetch([
      new Response(null, { status: 200, headers: { 'x-goog-upload-url': UPLOAD_ADDRESS } }),
      json({ file: { ...FILE, state: 'PROCESSING' } }),
      json({ ...FILE, state: 'FAILED' }),
      new Response(null, { status: 200 }),
    ]);
    const result = await geminiEditor(KEY, net).ask(WITH_CLIP);
    expect(result.ok ? null : result.error.kind).toBe('rejected');
    expect(net.calls.at(-1)?.method).toBe('DELETE');
  });
});

describe('gemini adapter: when Google does not answer', () => {
  it('passes over a model the key may not use, for the next one of its role', async () => {
    const net = scriptedFetch([refusal('permission_denied', 403), answer({ ok: true })]);
    const result = await geminiEditor(KEY, net).ask(ASK);
    expect(result.ok).toBe(true);
    expect(net.calls.map((call) => sentBody(call).model)).toEqual([...GEMINI_MODELS.review]);
  });

  it('asks once more after a passing failure, and then says it is unavailable', async () => {
    const net = scriptedFetch([refusal('service_unavailable', 503), new Error('socket hang up'), refusal('permission_denied', 403)]);
    const result = await geminiEditor(KEY, net).ask(ASK);
    expect(result.ok ? null : result.error.kind).toBe('unavailable');
    expect(net.calls).toHaveLength(2);
    expect(net.waits).toHaveLength(1);
  });

  it('does not try another model, or again, for a key Google refuses', async () => {
    const net = scriptedFetch([refusal('authentication', 401)]);
    const result = await geminiEditor(KEY, net).ask(ASK);
    expect(result.ok ? null : result.error.kind).toBe('unauthorized');
    expect(net.calls).toHaveLength(1);
  });

  it('says an answer Google\'s policy stopped was blocked, with Google\'s code', async () => {
    const stopped = json({ status: 'failed', error: { code: 'safety', message: 'blocked' } });
    const result = await geminiEditor(KEY, scriptedFetch([stopped])).ask(ASK);
    expect(result.ok ? null : result.error).toMatchObject({ kind: 'blocked', code: 'safety' });
  });

  it('keeps no line of a fetch that failed, since it may carry an address', async () => {
    const net = scriptedFetch([new Error(`getaddrinfo ENOTFOUND host?key=${KEY}`), new Error('again')]);
    const result = await geminiEditor(KEY, net).ask(ASK);
    expect(result.ok ? '' : JSON.stringify(result.error)).not.toContain(KEY);
  });
});

describe('geminiError', () => {
  it.each([
    ['authentication', 401, 'unauthorized'],
    ['payment_required', 402, 'billing'],
    ['failed_precondition', 400, 'billing'],
    ['permission_denied', 403, 'forbidden'],
    ['model_not_found', 404, 'forbidden'],
    ['rate_limit_exceeded', 429, 'limit'],
    ['quota_exceeded', 429, 'limit'],
    ['too_many_requests', 429, 'limit'],
    ['api_error', 500, 'unavailable'],
    ['service_unavailable', 503, 'unavailable'],
    ['deadline_exceeded', 504, 'unavailable'],
    ['prohibited_content', 400, 'blocked'],
    ['invalid_request', 400, 'rejected'],
  ])('reads %s (HTTP %i) as %s', (code, status, kind) => {
    expect(geminiError(status, JSON.stringify({ error: { code, message: 'm' } }), KEY).kind).toBe(kind);
  });

  it('reads a key Google does not know from its 400 as a refused key', () => {
    const body = JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } });
    expect(geminiError(400, body, KEY).kind).toBe('unauthorized');
  });

  it('reads a body that is not JSON by its status, and never keeps a key a message echoed', () => {
    expect(geminiError(502, '<html>bad gateway</html>', KEY).kind).toBe('unavailable');
    const echoed = geminiError(400, JSON.stringify({ error: { code: 'invalid_request', message: `bad key ${KEY} given` } }), KEY);
    expect(JSON.stringify(echoed)).not.toContain(KEY);
  });
});

describe('a key, checked and shaped', () => {
  it('says a key works when Google answers with it, and why when it does not', async () => {
    expect(await checkGeminiKey(KEY, scriptedFetch([answer({ ok: true })]))).toBeNull();
    expect((await checkGeminiKey(KEY, scriptedFetch([refusal('authentication', 401)])))?.kind).toBe('unauthorized');
  });

  it('sends nothing of a customer with the check', async () => {
    const net = scriptedFetch([answer({ ok: true })]);
    await checkGeminiKey(KEY, net);
    expect(sentBody(net.calls[0])).toMatchObject({ store: false, input: [{ type: 'text', text: 'ok?' }] });
  });

  it('takes a key as Google hands one out, and nothing with a space or a line in it', () => {
    expect(geminiKeyShape.safeParse(`  ${KEY}  `).success).toBe(true);
    expect(geminiKeyShape.safeParse('short').success).toBe(false);
    expect(geminiKeyShape.safeParse(`${KEY}\r\nx-injected: 1`).success).toBe(false);
    expect(geminiKeyShape.safeParse(`${KEY} extra`).success).toBe(false);
  });

  it('knows Google\'s own host from every other', () => {
    expect(isGeminiAddress(UPLOAD_ADDRESS)).toBe(true);
    expect(isGeminiAddress('http://generativelanguage.googleapis.com/x')).toBe(false);
    expect(isGeminiAddress('https://generativelanguage.googleapis.com.evil.example/x')).toBe(false);
    expect(isGeminiAddress('https://user:pass@generativelanguage.googleapis.com/x')).toBe(false);
    expect(isGeminiAddress('not an address')).toBe(false);
  });
});

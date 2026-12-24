import { describe, expect, it } from 'vitest';

import { LISTENER_MODEL, listenWith, type AiRunner } from './workers-ai';

/**
 * The recogniser on Workers AI (ADR-173, plan decision D2): one chunk of a video's sound heard by Whisper through the
 * Worker's own binding. What is promised: the sound goes as base64, as Cloudflare's model page sends it; the answer is
 * read only as far as its schema says (segments with words, each with its start and its end), and the words come back
 * on the chunk's clock in the media service's own shape.
 */

const SOUND = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3]);

type Asked = { model: string; input: Record<string, unknown>; options: Record<string, unknown> };

function runner(answer: unknown): AiRunner & { readonly asked: Asked[] } {
  const asked: Asked[] = [];
  return {
    asked,
    run: async (model, input, options) => {
      asked.push({ model, input, options });
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

/** A refusal as Workers AI answers one: the binding's own source reads these members (workerd, `ai-api.ts`). */
const refusalOf = (status: number, internalCode: number, description: string, headers: Record<string, string> = {}) =>
  Response.json({ name: 'AiError', internalCode, description }, { status, headers: { 'cf-ai-req-id': 'req-7', ...headers } });

const WHISPER = {
  transcription_info: { language: 'ar', duration: 604.2 },
  text: 'أهلا بيكم في الحلقة',
  segments: [
    { start: 0, end: 2.4, text: 'أهلا بيكم', words: [{ word: ' أهلا', start: 0.32, end: 0.81 }, { word: ' بيكم', start: 0.81, end: 1.2 }] },
    { start: 2.4, end: 4, text: 'في الحلقة', words: [{ word: ' في', start: 2.5, end: 2.61 }, { word: ' الحلقة', start: 2.61, end: 3.3333333 }] },
  ],
};

describe('listenWith (Workers AI)', () => {
  it('sends the chunk to Whisper as base64 and answers its words on the chunk’s clock, in the media service’s shape', async () => {
    const ai = runner(Response.json(WHISPER));
    const heard = await listenWith(ai)(SOUND);
    expect(ai.asked).toEqual([{ model: LISTENER_MODEL, input: { audio: Buffer.from(SOUND).toString('base64') }, options: { returnRawResponse: true } }]);
    expect(heard).toEqual({
      ok: true,
      value: {
        seconds: 604.2,
        words: [
          { w: ' أهلا', t0: 0.32, t1: 0.81 },
          { w: ' بيكم', t0: 0.81, t1: 1.2 },
          { w: ' في', t0: 2.5, t1: 2.61 },
          { w: ' الحلقة', t0: 2.61, t1: 3.333 },
        ],
      },
    });
  });

  it('takes the last word’s end for the length when the answer names none, and a segment without words as silence', async () => {
    const heard = await listenWith(runner({ segments: [{ start: 0, end: 1, text: '' }, { words: [{ word: 'hi', start: 1, end: 1.5 }] }] }))(SOUND);
    expect(heard).toEqual({ ok: true, value: { seconds: 1.5, words: [{ w: 'hi', t0: 1, t1: 1.5 }] } });
  });

  it('drops a word whose end is before its start, or that is far longer than any word', async () => {
    const segments = [{ words: [{ word: 'bad', start: 2, end: 1 }, { word: 'x'.repeat(201), start: 3, end: 4 }, { word: 'ok', start: 5, end: 6 }] }];
    const heard = await listenWith(runner({ segments }))(SOUND);
    expect(heard).toEqual({ ok: true, value: { seconds: 6, words: [{ w: 'ok', t0: 5, t1: 6 }] } });
  });

  it('reads an answer the binding has already opened the same way', async () => {
    expect(await listenWith(runner(WHISPER))(SOUND)).toMatchObject({ ok: true, value: { seconds: 604.2 } });
  });

  it('says of a refusal its status, its code, Cloudflare’s words and request, and when it may be asked again', async () => {
    const full = refusalOf(429, 3040, 'Capacity temporarily exceeded, please try again.', { 'retry-after': '7' });
    expect(await listenWith(runner(full))(SOUND)).toEqual({
      ok: false,
      error: {
        kind: 'failed',
        passing: true,
        detail: '3040: Capacity temporarily exceeded, please try again.',
        status: 429,
        code: 3040,
        request: 'req-7',
        retryAfterMs: 7_000,
      },
    });
  });

  it('reads a refusal in the shape of Cloudflare’s API, and one in no shape at all', async () => {
    const shaped = Response.json({ success: false, errors: [{ code: 7502, message: 'Something went wrong' }] }, { status: 500 });
    expect(await listenWith(runner(shaped))(SOUND)).toEqual({
      ok: false,
      error: { kind: 'failed', passing: true, detail: '7502: Something went wrong', status: 500, code: 7502 },
    });
    const bare = new Response(`<html>${'x'.repeat(5_000)}`, { status: 502 });
    const heard = await listenWith(runner(bare))(SOUND);
    expect(heard).toMatchObject({ ok: false, error: { kind: 'failed', passing: true, status: 502 } });
    expect(JSON.stringify(heard).length).toBeLessThan(450);
  });

  it.each([
    [408, 3007, true],
    [429, 3040, true],
    [500, 3043, true],
    [503, 0, true],
    // the account's daily share is spent until midnight UTC: the same status as a full model, and no wait helps
    [429, 3036, false],
    [400, 5004, false],
    [403, 5018, false],
    [413, 3006, false],
  ])('a refusal with status %i and code %i may pass: %s', async (status, code, passing) => {
    expect(await listenWith(runner(refusalOf(status, code, 'words')))(SOUND)).toMatchObject({ ok: false, error: { kind: 'failed', passing } });
  });

  it('takes a call that never reached Cloudflare, or that the binding threw for, as one that may pass, but for a spent daily share', async () => {
    expect(await listenWith(runner(new Error('Network connection lost.')))(SOUND)).toEqual({
      ok: false,
      error: { kind: 'failed', passing: true, detail: 'Network connection lost.' },
    });
    expect(await listenWith(runner(new Error('3040: Capacity temporarily exceeded, please try again.')))(SOUND)).toMatchObject({
      ok: false,
      error: { kind: 'failed', passing: true, code: 3040 },
    });
    expect(await listenWith(runner(new Error('AiError: 3036: You have used up your daily free allocation')))(SOUND)).toMatchObject({
      ok: false,
      error: { kind: 'failed', passing: false, code: 3036 },
    });
  });

  it('says so when Whisper answered what is not its schema, or the Worker has no binding', async () => {
    for (const answer of [{ segments: 'none' }, Response.json({ segments: 'none' }), new Response('not json')]) {
      expect(await listenWith(runner(answer))(SOUND)).toEqual({ ok: false, error: { kind: 'malformed' } });
    }
    expect(await listenWith(undefined)(SOUND)).toEqual({ ok: false, error: { kind: 'missing' } });
  });
});

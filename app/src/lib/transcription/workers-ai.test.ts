import { describe, expect, it } from 'vitest';

import { LISTENER_MODEL, listenWith, type AiRunner } from './workers-ai';

/**
 * The recogniser on Workers AI (ADR-173, plan decision D2): one chunk of a video's sound heard by Whisper through the
 * Worker's own binding. What is promised: the sound goes as base64, as Cloudflare's model page sends it; the answer is
 * read only as far as its schema says (segments with words, each with its start and its end), and the words come back
 * on the chunk's clock in the media service's own shape.
 */

const SOUND = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3]);

function runner(answer: unknown): AiRunner & { readonly asked: { model: string; input: Record<string, unknown> }[] } {
  const asked: { model: string; input: Record<string, unknown> }[] = [];
  return {
    asked,
    run: async (model, input) => {
      asked.push({ model, input });
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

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
    const ai = runner(WHISPER);
    const heard = await listenWith(ai)(SOUND);
    expect(ai.asked).toEqual([{ model: LISTENER_MODEL, input: { audio: Buffer.from(SOUND).toString('base64') } }]);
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

  it('says so when Whisper failed, answered what is not its schema, or the Worker has no binding', async () => {
    expect(await listenWith(runner(new Error('AiError: 3010: Invalid or incomplete input')))(SOUND)).toEqual({
      ok: false,
      error: { kind: 'failed', detail: 'AiError: 3010: Invalid or incomplete input' },
    });
    expect(await listenWith(runner({ segments: 'none' }))(SOUND)).toEqual({ ok: false, error: { kind: 'malformed' } });
    expect(await listenWith(undefined)(SOUND)).toEqual({ ok: false, error: { kind: 'missing' } });
  });
});

import { describe, expect, it } from 'vitest';

import { correctCaptions } from './caption-spelling';
import type { ClipLine } from './clip-lines';
import { editorFail, editorOk, type EditorAsk, type EditorError, type EditorModel } from './port';

type Scripted = EditorModel & { readonly asks: EditorAsk[] };

const isError = (value: unknown): value is EditorError => typeof value === 'object' && value !== null && 'kind' in value && 'detail' in value;

/** A model that answers from a script, in order, and keeps what it was asked. */
function scripted(answers: readonly unknown[], hears = true): Scripted {
  const left = [...answers];
  const asks: EditorAsk[] = [];
  return {
    provider: 'gemini',
    hears,
    asks,
    async ask(ask) {
      asks.push(ask);
      const next = left.shift();
      if (next === undefined) throw new Error(`the script ran out at ask ${asks.length}`);
      return isError(next) ? editorFail(next) : editorOk({ json: next, model: 'write-model', usage: { input: 900, output: 40 } });
    },
  };
}

const SOUND = new Uint8Array([79, 103, 103, 83]);
const LINES: readonly ClipLine[] = [
  { i: 1, from: 0, to: 2.5, text: 'هنبدأ النهارده بالكراءة' },
  { i: 2, from: 2.5, to: 5, text: 'وكل واحد يسمع بنفسه' },
];
const named = (...corrections: unknown[]) => ({ corrections });

describe('correctCaptions', () => {
  it('hands back the lines a correction changed, and no other', async () => {
    const result = await correctCaptions(scripted([named({ line: 1, heard: 'بالكراءة', right: 'بالقراءة' })]), { sound: SOUND, lines: LINES });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toEqual({ lines: [{ i: 1, text: 'هنبدأ النهارده بالقراءة' }], corrected: 1, refused: 0, usage: { input: 900, output: 40 } });
  });

  it('changes nothing when the model finds nothing misspelt', async () => {
    const result = await correctCaptions(scripted([named()]), { sound: SOUND, lines: LINES });
    expect(result).toMatchObject({ ok: true, value: { lines: [], corrected: 0, refused: 0 } });
  });

  it('gives the model the clip\'s sound and its numbered lines, and nothing else', async () => {
    const model = scripted([named()]);
    await correctCaptions(model, { sound: SOUND, lines: LINES });
    const [sound, lines, ...rest] = model.asks[0]?.parts ?? [];
    expect(sound).toEqual({ kind: 'sound', bytes: SOUND, type: 'audio/ogg' });
    expect(lines).toMatchObject({ kind: 'text', text: expect.stringContaining('1. [0.0 to 2.5] هنبدأ النهارده بالكراءة') });
    expect(rest).toEqual([]);
  });

  it('refuses what is not a respelling, one correction at a time, and keeps the good one', async () => {
    const model = scripted([named({ line: 2, heard: 'واحد', right: 'إنسان' }, 'بالقراءة', { line: 1, heard: 'بالكراءة', right: 'بالقراءة' })]);
    const result = await correctCaptions(model, { sound: SOUND, lines: LINES });
    expect(result).toMatchObject({ ok: true, value: { lines: [{ i: 1, text: 'هنبدأ النهارده بالقراءة' }], corrected: 1, refused: 2 } });
    expect(model.asks).toHaveLength(1);
  });

  it('asks once more for an answer in another shape, then says so', async () => {
    const model = scripted([{ lines: [] }, { lines: [] }]);
    expect(await correctCaptions(model, { sound: SOUND, lines: LINES })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(model.asks).toHaveLength(2);
  });

  it('asks nothing of a model that cannot hear: spelling is judged by the sound, never by the look of a word', async () => {
    const model = scripted([], false);
    expect(await correctCaptions(model, { sound: SOUND, lines: LINES })).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(model.asks).toHaveLength(0);
  });

  it('hands on a model that did not answer', async () => {
    const model = scripted([{ kind: 'limit', detail: '429' }]);
    expect(await correctCaptions(model, { sound: SOUND, lines: LINES })).toEqual({ ok: false, error: { kind: 'limit', detail: '429' } });
  });
});

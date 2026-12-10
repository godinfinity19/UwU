import { describe, expect, it } from 'vitest';

import { editorFail, editorOk, type EditorAsk, type EditorError, type EditorModel } from './port';
import { writeClipWords } from './write-words';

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
      if (next === undefined) throw new Error(`the script ran out at ask ${asks.length} (${ask.role})`);
      return isError(next) ? editorFail(next) : editorOk({ json: next, model: `${ask.role}-model`, usage: { input: 10, output: 5 } });
    },
  };
}

const CLIP = { bytes: new Uint8Array([1, 2, 3]) };
const SAID = 'اللي خانك مايستاهلش دمعة. قوم واقف تاني.';
const heard = (said = SAID, language = 'ar-EG') => ({ language, said, about: 'كلام عن التعافي بعد الخيانة.' });
const youtube = (title = 'اللي خانك مايستاهلش دمعة') => ({ title, text: 'إزاي تقوم تاني', tags: ['التعافي', 'الخيانة'] });
const tiktok = (text = 'قوم واقف تاني') => ({ text, tags: ['تعافي'] });
const pass = { faithful: true, safe: true, why: 'ok' };
const textOf = (ask: EditorAsk | undefined): string => (ask?.parts ?? []).map((part) => (part.kind === 'text' ? part.text : '<clip>')).join('\n');

describe('writeClipWords', () => {
  it('hands back words that fit and that a second model read, with who wrote them and what it cost', async () => {
    const model = scripted([{ heard: heard(), platforms: { youtube: youtube(), tiktok: tiktok() } }, { sensitive: [], platforms: { youtube: pass, tiktok: pass } }]);
    const result = await writeClipWords(model, { platforms: ['youtube', 'tiktok'], clip: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.words.youtube?.title).toBe('اللي خانك مايستاهلش دمعة');
    expect(result.value.words.tiktok?.tags).toEqual(['تعافي']);
    expect(result.value.held).toEqual({});
    expect(result.value.language).toBe('ar-EG');
    expect(result.value.by).toMatchObject({ provider: 'gemini', writer: 'write-model', reviewer: 'review-model' });
    expect(result.value.usage).toEqual({ input: 20, output: 10 });
  });

  it('lets the writer hear the clip and gives the second reader only what was said', async () => {
    const model = scripted([{ heard: heard(), platforms: { tiktok: tiktok() } }, { sensitive: [], platforms: { tiktok: pass } }]);
    await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'review']);
    // the clip is all the writer is handed: nothing about the video it was cut from goes with it (ADR-138)
    expect(model.asks[0]?.parts).toEqual([{ kind: 'clip', bytes: CLIP.bytes }]);
    expect(model.asks[1]?.parts.every((part) => part.kind === 'text')).toBe(true);
    expect(textOf(model.asks[1])).toContain(SAID);
  });

  it('asks once more for words that do not fit, saying what was wrong, and reads the new ones too', async () => {
    const model = scripted([
      { heard: heard(), platforms: { youtube: youtube('ك'.repeat(101)), tiktok: tiktok() } },
      { sensitive: [], platforms: { tiktok: pass } },
      { platforms: { youtube: youtube() } },
      { sensitive: [], platforms: { youtube: pass } },
    ]);
    const result = await writeClipWords(model, { platforms: ['youtube', 'tiktok'], clip: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'review', 'write', 'review']);
    expect(textOf(model.asks[2])).toContain('101');
    // the rewrite is given what was said as words: the clip is not sent a second time
    expect(model.asks[2]?.parts.every((part) => part.kind === 'text')).toBe(true);
    expect(result.value.words.youtube?.title).toBe('اللي خانك مايستاهلش دمعة');
    expect(result.value.held).toEqual({});
  });

  it('writes in the language asked, and tells the rewrite and the second reader so', async () => {
    const english = (title: string) => ({ title, text: 'Standing up again', tags: ['recovery'] });
    const model = scripted([
      { heard: heard(), platforms: { youtube: english('S'.repeat(101)) } },
      { platforms: { youtube: english('Stand up again') } },
      { sensitive: [], platforms: { youtube: pass } },
    ]);
    const result = await writeClipWords(model, { platforms: ['youtube'], clip: CLIP, language: 'en' });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.held).toEqual({});
    expect(result.value.words.youtube?.title).toBe('Stand up again');
    expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'write', 'review']);
    expect(model.asks[0]?.instructions).toContain('THE LANGUAGE TO WRITE IN: en');
    expect(model.asks[1]?.instructions).toContain('THE LANGUAGE TO WRITE IN: en');
    // the second reader is told the words are in that language on purpose, so it reads them as true or not, only
    expect(textOf(model.asks[2])).toContain('THE WORDS WERE ASKED IN: en');
    // what was heard is still written down in the language it was said in
    expect(result.value.language).toBe('ar-EG');
  });

  it('says nothing of a language when none is asked: the speaker\'s own', async () => {
    const model = scripted([{ heard: heard(), platforms: { youtube: youtube() } }, { sensitive: [], platforms: { youtube: pass } }]);
    await writeClipWords(model, { platforms: ['youtube'], clip: CLIP });
    const sent = model.asks.map((ask) => `${ask.instructions}\n${textOf(ask)}`).join('\n');
    expect(sent).not.toContain('THE LANGUAGE TO WRITE IN');
    expect(sent).not.toContain('THE WORDS WERE ASKED IN');
  });

  it('holds what the second reader sends back twice, and keeps what it passed', async () => {
    const fail = { faithful: false, safe: true, why: 'the clip never promises this' };
    const model = scripted([
      { heard: heard(), platforms: { youtube: youtube(), tiktok: tiktok() } },
      { sensitive: [], platforms: { youtube: pass, tiktok: fail } },
      { platforms: { tiktok: tiktok('كلام تاني') } },
      { sensitive: [], platforms: { tiktok: fail } },
    ]);
    const result = await writeClipWords(model, { platforms: ['youtube', 'tiktok'], clip: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(Object.keys(result.value.words)).toEqual(['youtube']);
    expect(result.value.held).toEqual({ tiktok: 'unfaithful' });
    expect(textOf(model.asks[2])).toContain('the clip never promises this');
  });

  it('does not pass words the second reader gave no answer for', async () => {
    const model = scripted([{ heard: heard(), platforms: { youtube: youtube(), tiktok: tiktok() } }, { sensitive: [], platforms: { youtube: pass } }, { platforms: {} }]);
    const result = await writeClipWords(model, { platforms: ['youtube', 'tiktok'], clip: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.held).toEqual({ tiktok: 'unsafe' });
    expect(Object.keys(result.value.words)).toEqual(['youtube']);
  });

  it('holds a word never published without asking for it again', async () => {
    const model = scripted([{ heard: heard(), platforms: { tiktok: tiktok('this is bullshit') } }]);
    const result = await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.held).toEqual({ tiktok: 'banned' });
    expect(model.asks).toHaveLength(1);
  });

  it('sends back a charged word the clip does not say, and keeps the reason when it is not cured', async () => {
    const model = scripted([{ heard: heard('كلام عن الشغل والفلوس'), platforms: { tiktok: tiktok('خانك أقرب الناس') } }, { platforms: {} }]);
    const result = await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.held).toEqual({ tiktok: 'unsaid' });
    expect(textOf(model.asks[1])).toContain('nobody in the clip');
  });

  it('asks again for an answer in the wrong shape, once, and refuses the second', async () => {
    const twice = scripted([{ nope: true }, { heard: heard(), platforms: { tiktok: tiktok() } }, { sensitive: [], platforms: { tiktok: pass } }]);
    expect((await writeClipWords(twice, { platforms: ['tiktok'], clip: CLIP })).ok).toBe(true);

    const never = scripted([{ nope: true }, { still: 'wrong' }]);
    const refused = await writeClipWords(never, { platforms: ['tiktok'], clip: CLIP });
    expect(refused.ok ? null : refused.error.kind).toBe('malformed');
    expect(never.asks).toHaveLength(2);
  });

  it('stops at the first refusal of a key, with nothing more asked', async () => {
    const model = scripted([{ kind: 'unauthorized', detail: 'API key not valid' }]);
    const result = await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    expect(result.ok ? null : result.error.kind).toBe('unauthorized');
    expect(model.asks).toHaveLength(1);
  });

  it('fails when the second reader cannot be reached: words nobody read twice do not leave', async () => {
    const model = scripted([{ heard: heard(), platforms: { tiktok: tiktok() } }, { kind: 'unavailable', detail: 'overloaded' }]);
    const result = await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    expect(result.ok ? null : result.error.kind).toBe('unavailable');
  });

  it('names only the sensitive topics on the room\'s own list', async () => {
    const model = scripted([{ heard: heard(), platforms: { tiktok: tiktok() } }, { sensitive: ['sorcery', 'made-up', 'sorcery'], platforms: { tiktok: pass } }]);
    const result = await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    expect(result.ok ? result.value.sensitive : null).toEqual(['sorcery']);
  });

  it('gives a model that does not hear the clip\'s words instead, and asks nothing when there is neither', async () => {
    const deaf = scripted([{ heard: heard(), platforms: { tiktok: tiktok() } }, { sensitive: [], platforms: { tiktok: pass } }], false);
    await writeClipWords(deaf, { platforms: ['tiktok'], clip: { bytes: CLIP.bytes, words: SAID } });
    expect(deaf.asks[0]?.parts.every((part) => part.kind === 'text')).toBe(true);
    expect(textOf(deaf.asks[0])).toContain(SAID);

    const nothing = scripted([], false);
    const refused = await writeClipWords(nothing, { platforms: ['tiktok'], clip: { bytes: CLIP.bytes } });
    expect(refused.ok ? null : refused.error.kind).toBe('malformed');
    expect(nothing.asks).toHaveLength(0);
  });

  it('writes for each platform once, and for none it does not know', async () => {
    const model = scripted([{ heard: heard(), platforms: { tiktok: tiktok() } }, { sensitive: [], platforms: { tiktok: pass } }]);
    const result = await writeClipWords(model, { platforms: ['tiktok', 'tiktok', 'myspace' as never], clip: CLIP });
    expect(result.ok ? Object.keys(result.value.words) : null).toEqual(['tiktok']);
    expect(model.asks[0]?.instructions).not.toContain('myspace');
    expect((await writeClipWords(scripted([]), { platforms: [], clip: CLIP })).ok).toBe(false);
  });

  it('says the language is undetermined when the model names none it can be read as', async () => {
    const model = scripted([{ heard: heard(SAID, 'Egyptian Arabic, mostly'), platforms: { tiktok: tiktok() } }, { sensitive: [], platforms: { tiktok: pass } }]);
    const result = await writeClipWords(model, { platforms: ['tiktok'], clip: CLIP });
    expect(result.ok ? result.value.language : null).toBe('und');
  });
});

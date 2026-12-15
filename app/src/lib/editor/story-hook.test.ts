import { describe, expect, it } from 'vitest';

import { countWords } from '@/lib/text';

import { fitHook } from './hook-fit';
import { editorFail, editorOk, type EditorAsk, type EditorError, type EditorModel } from './port';
import { burnableHook, HOOK, HOOK_RULES_VERSION, plainHook, writeStoryHook, type HookPlace, type StoryPlace } from './story-hook';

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

const STORY = { bytes: new Uint8Array([7, 8, 9]) };
const SAID = 'أنا سبت الشغل في يوم واحد، ومحدش صدق اللي حصل بعدها.';
const heard = (said = SAID, language = 'ar-EG') => ({ language, said, about: 'واحد ساب شغله فجأة.' });
const LINE = 'ساب شغله ليه؟';
const draft = (hook: string, said = SAID, language = 'ar-EG') => ({ heard: heard(said, language), hook });
const pass = { faithful: true, safe: true, why: 'ok' };
const PART: StoryPlace = { kind: 'part', n: 3, of: 8 };
const textOf = (ask: EditorAsk | undefined): string => (ask?.parts ?? []).map((part) => (part.kind === 'text' ? part.text : '<clip>')).join('\n');

describe('writeStoryHook', () => {
  it('hands back a line the room and a second reader passed, with our own words for where it sends the viewer', async () => {
    const model = scripted([draft(LINE), pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toMatchObject({ hook: LINE, destination: 'التكملة في الجاية', language: 'ar', held: null });
    expect(result.value.by).toEqual({ provider: 'gemini', writer: 'write-model', reviewer: 'review-model', rules: HOOK_RULES_VERSION });
    expect(result.value.usage).toEqual({ input: 20, output: 10 });
  });

  it('sends a passage\'s last part and a highlight to the full video, and a part before the last to the next story', async () => {
    const destinationOf = async (place: StoryPlace): Promise<string | null> => {
      const result = await writeStoryHook(scripted([draft(LINE), pass]), { clip: STORY, place });
      return result.ok ? result.value.destination : null;
    };
    expect(await destinationOf({ kind: 'part', n: 7, of: 8 })).toBe('التكملة في الجاية');
    expect(await destinationOf({ kind: 'part', n: 8, of: 8 })).toBe('الحلقة كاملة بالقناة');
    expect(await destinationOf({ kind: 'highlight' })).toBe('الحلقة كاملة بالقناة');
  });

  it('tells the writer where the story stands, and that the room says where to watch next', async () => {
    const model = scripted([draft(LINE), pass]);
    await writeStoryHook(model, { clip: STORY, place: PART });
    expect(model.asks[0]?.instructions).toContain('part 3 of 8');
    expect(model.asks[0]?.instructions).toContain(`at most ${HOOK.words} words and ${HOOK.max} characters`);
    expect(model.asks[0]?.instructions).toContain('Do not say where to watch next');
  });

  it('tells the writer and the second reader a clip of a clips run is a clip, and sends its viewer to the full video (ADR-152)', async () => {
    const model = scripted([draft(LINE), pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: { kind: 'clip' } });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toMatchObject({ hook: LINE, destination: 'الحلقة كاملة بالقناة', held: null });
    const [write, review] = model.asks;
    expect(write?.instructions).toContain('posted as a Reel, a YouTube Short or a TikTok video');
    expect(write?.instructions).toContain('Hear the clip.');
    expect(write?.instructions).not.toMatch(/\bstor(y|ies)\b/);
    expect(review?.instructions).toContain('the picture of a clip published under');
    expect(review?.instructions).not.toMatch(/\bstor(y|ies)\b/);
    expect(textOf(review)).toContain('WHAT IS SAID IN THE CLIP');
  });

  it('keeps a story\'s every word: the clip\'s words are another place, never a change to a story\'s ask', async () => {
    const model = scripted([draft(LINE), pass]);
    await writeStoryHook(model, { clip: STORY, place: PART });
    const [write, review] = model.asks;
    expect(write?.instructions).toContain('This clip is a story: a vertical video of at most a minute');
    expect(write?.instructions).toContain('Hear the story.');
    expect(write?.instructions).not.toContain('a Reel, a YouTube Short');
    expect(review?.instructions).toContain('the picture of a story published under');
    expect(textOf(review)).toContain('WHAT IS SAID IN THE STORY');
  });

  it('writes in English, with English words for the destination, when the story is spoken in English', async () => {
    const said = 'I quit my job in one day, and nobody believed what happened next.';
    const model = scripted([draft('She quit suddenly', said, 'en-US'), pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: { kind: 'highlight' } });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toMatchObject({ language: 'en', destination: 'Watch full episode' });
  });

  it('hands the writer the story alone, and the second reader only what was said and the line', async () => {
    const model = scripted([draft(LINE), pass]);
    await writeStoryHook(model, { clip: STORY, place: PART });
    expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'review']);
    // the story is all the writer is handed: nothing about the video it was cut from goes with it (ADR-138)
    expect(model.asks[0]?.parts).toEqual([{ kind: 'clip', bytes: STORY.bytes }]);
    expect(model.asks[1]?.parts.every((part) => part.kind === 'text')).toBe(true);
    expect(textOf(model.asks[1])).toContain(SAID);
    expect(textOf(model.asks[1])).toContain(LINE);
  });

  it('sends back a line that promises a link or a tap, or asks for a follow, and uses the line written again', async () => {
    const english = 'I quit my job in one day.';
    const cases = [
      { promise: 'اضغط على الرابط وشوف اللي حصل', said: SAID, language: 'ar-EG', cured: LINE },
      { promise: 'تابعونا عشان تعرفوا اللي حصل', said: SAID, language: 'ar-EG', cured: LINE },
      { promise: 'Tap the link to see what happened', said: english, language: 'en-US', cured: 'She quit suddenly' },
      { promise: 'Swipe up to see what happened', said: english, language: 'en-US', cured: 'She quit suddenly' },
    ];
    for (const { promise, said, language, cured } of cases) {
      const model = scripted([draft(promise, said, language), { hook: cured }, pass]);
      const result = await writeStoryHook(model, { clip: STORY, place: PART });
      if (!result.ok) throw new Error(result.error.kind);
      expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'write', 'review']);
      expect(textOf(model.asks[1])).toContain('no link');
      expect(result.value.hook).toBe(cured);
    }
  });

  it('sends back a line that says where to watch next, since the room says that itself', async () => {
    const model = scripted([draft('سبت الشغل، والتكملة في الستوري الجاية'), { hook: LINE }, pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(textOf(model.asks[1])).toContain('where to watch next');
    expect(result.value.hook).toBe(LINE);
  });

  it('never cuts a long line short: it is sent back with its length', async () => {
    const long = 'سبت الشغل '.repeat(8).trim();
    const model = scripted([draft(long), { hook: LINE }, pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(textOf(model.asks[1])).toContain(String(long.length));
    expect(result.value.hook).toBe(LINE);
  });

  it('sends back a line of more than three words, with how many it has', async () => {
    const model = scripted([draft('سبت الشغل في يوم'), { hook: LINE }, pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(textOf(model.asks[1])).toContain('4 words');
    expect(result.value.hook).toBe(LINE);
    expect(HOOK.words).toBe(3);
  });

  it('sends back a charged word the story never says', async () => {
    const model = scripted([draft('أقرب الناس خانه وساب الشغل'), { hook: LINE }, pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(textOf(model.asks[1])).toContain('nobody in the story');
    expect(result.value.hook).toBe(LINE);
  });

  it('sends back a line written in the other language\'s letters', async () => {
    const model = scripted([draft('He quit in one day'), { hook: LINE }, pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(textOf(model.asks[1])).toContain('Arabic');
    expect(result.value.hook).toBe(LINE);
  });

  it('keeps only what the picture can draw: no emoji, no quotes around the line, one line', async () => {
    const model = scripted([draft('«ساب شغله 😢\nليه»'), pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    expect(result.ok ? result.value.hook : null).toBe('ساب شغله ليه');
  });

  it('cures the second reader\'s no once with its reason, then with a stricter ask, then takes the plain line', async () => {
    const no = { faithful: false, safe: true, why: 'the story never says nobody believed him' };
    const model = scripted([draft(LINE), no, { hook: 'ساب الشغل ليه' }, no, { hook: 'سبت الشغل فجأة' }, no]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'review', 'write', 'review', 'write', 'review']);
    expect(textOf(model.asks[2])).toContain('the story never says nobody believed him');
    // the third writing is asked more strictly than the second
    expect(model.asks[4]?.instructions).not.toBe(model.asks[2]?.instructions);
    expect(model.asks[4]?.instructions).toContain('plainest');
    expect(result.value).toMatchObject({ hook: null, held: 'unfaithful', destination: 'التكملة في الجاية' });
  });

  it('asks a word never published again only the strict way, then takes the plain line', async () => {
    const model = scripted([draft('this is bullshit'), { hook: 'still bullshit' }]);
    const result = await writeStoryHook(model, { clip: STORY, place: { kind: 'highlight' } });
    if (!result.ok) throw new Error(result.error.kind);
    expect(model.asks.map((ask) => ask.role)).toEqual(['write', 'write']);
    expect(model.asks[1]?.instructions).toContain('plainest');
    expect(result.value).toMatchObject({ hook: null, held: 'banned', destination: 'الحلقة كاملة بالقناة' });
  });

  it('takes the plain line when a rewrite cannot be had, with the reason the line was first sent back', async () => {
    const model = scripted([draft('اضغط على الرابط'), { kind: 'unavailable', detail: 'overloaded' }, { kind: 'unavailable', detail: 'overloaded' }]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toMatchObject({ hook: null, held: 'promise' });
  });

  it('fails when the second reader cannot be reached: a line nobody read twice is never burned', async () => {
    const model = scripted([draft(LINE), { kind: 'unavailable', detail: 'overloaded' }]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    expect(result.ok ? null : result.error.kind).toBe('unavailable');
  });

  it('stops at the writer\'s first refusal, so the story can wait and be asked again', async () => {
    const model = scripted([{ kind: 'unauthorized', detail: 'API key not valid' }]);
    const result = await writeStoryHook(model, { clip: STORY, place: PART });
    expect(result.ok ? null : result.error.kind).toBe('unauthorized');
    expect(model.asks).toHaveLength(1);
  });

  it('asks nothing for a place no run can give a story', async () => {
    for (const place of [{ kind: 'part', n: 0, of: 8 }, { kind: 'part', n: 9, of: 8 }, { kind: 'part', n: 1.5, of: 8 }, { kind: 'part', n: 1, of: 0 }] as const) {
      const model = scripted([]);
      const result = await writeStoryHook(model, { clip: STORY, place });
      expect(result.ok ? null : result.error.kind).toBe('malformed');
      expect(model.asks).toHaveLength(0);
    }
  });

  it('asks nothing for a story it cannot hear and has no words of', async () => {
    const deaf = scripted([], false);
    const result = await writeStoryHook(deaf, { clip: { bytes: STORY.bytes }, place: PART });
    expect(result.ok ? null : result.error.kind).toBe('malformed');
    expect(deaf.asks).toHaveLength(0);
  });
});

describe('burnableHook', () => {
  it('takes a line as the picture will draw it, and refuses one the room would never burn', () => {
    expect(burnableHook(' «ساب شغله 😢 ليه» ')).toBe('ساب شغله ليه');
    for (const refused of ['', '   ', 'سبت الشغل '.repeat(8), 'ساب شغله في يوم', 'this is bullshit', 'شوف www.example.com', 7, null]) {
      expect(burnableHook(refused)).toBeNull();
    }
  });
});

describe('plainHook', () => {
  it('is our words alone, for the story\'s place and language', () => {
    expect(plainHook({ kind: 'part', n: 1, of: 8 }, 'ar')).toEqual({
      hook: null,
      destination: 'التكملة في الجاية',
      language: 'ar',
      held: null,
      by: null,
      peak: null,
      usage: { input: 0, output: 0 },
    });
    expect(plainHook({ kind: 'part', n: 8, of: 8 }, 'en').destination).toBe('Watch full episode');
    expect(plainHook({ kind: 'highlight' }, 'ar').destination).toBe('الحلقة كاملة بالقناة');
    expect(plainHook({ kind: 'part', n: 2, of: 5 }, 'en').destination).toBe('To be continued');
    // a clip of a clips run is a moment of its own: there is no next part to send its viewer to
    expect(plainHook({ kind: 'clip' }, 'ar').destination).toBe('الحلقة كاملة بالقناة');
    expect(plainHook({ kind: 'clip' }, 'en').destination).toBe('Watch full episode');
  });

  it('says where to go next in three words at most, the owner’s word of 2026-12-05', () => {
    const places: readonly HookPlace[] = [{ kind: 'part', n: 1, of: 2 }, { kind: 'part', n: 2, of: 2 }, { kind: 'highlight' }, { kind: 'clip' }];
    for (const language of ['ar', 'en'] as const) {
      for (const place of places) expect(countWords(plainHook(place, language).destination)).toBeLessThanOrEqual(HOOK.words);
    }
  });

  it('sends back a writer’s line that repeats the room’s own words, in either language', () => {
    expect(fitHook('التكملة في الجاية', SAID, 'ar')).toMatchObject({ ok: false, holding: 'promise' });
    expect(fitHook('الحلقة كاملة بالقناة', SAID, 'ar')).toMatchObject({ ok: false, holding: 'promise' });
    expect(fitHook('To be continued', 'he left', 'en')).toMatchObject({ ok: false, holding: 'promise' });
    expect(fitHook('Watch full episode', 'he left', 'en')).toMatchObject({ ok: false, holding: 'promise' });
  });
});

describe('writeStoryHook from a clip\'s sound and its numbered lines, as the engine\'s workflow asks (ADR-166)', () => {
  const SOUND = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2]);
  const LINES = [
    { i: 1, from: 0, to: 2.5, text: 'أهلا بيكم يا جماعة' },
    { i: 2, from: 2.5, to: 6, text: 'أنا سبت الشغل في يوم واحد' },
    { i: 3, from: 6, to: 9.5, text: 'ومحدش صدق اللي حصل بعدها' },
  ];
  const CRAFT = 'HOW TO FIND THE STRONGEST MOMENT\nTake the turn, never the greeting.';
  const CLIP: HookPlace = { kind: 'clip' };
  const peaked = (hook: string, peak: unknown = { from: 2, to: 3, why: 'the turn' }) => ({ ...draft(hook), peak });
  const fromSound = { clip: { sound: SOUND }, place: CLIP, lines: LINES, craft: CRAFT, seconds: 183.7 };

  it('hears the sound, reads the lines by their numbers, and names the strongest moment by them', async () => {
    const model = scripted([peaked(LINE), pass]);
    const result = await writeStoryHook(model, fromSound);
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toMatchObject({ hook: LINE, destination: 'الحلقة كاملة بالقناة', held: null, peak: { from: 2, to: 3 } });
    const [write, review] = model.asks;
    expect(write?.parts[0]).toEqual({ kind: 'sound', bytes: SOUND, type: 'audio/ogg' });
    expect(textOf(write)).toContain('2. [2.5 to 6.0] أنا سبت الشغل في يوم واحد');
    expect(write?.schema).toMatchObject({ required: ['heard', 'peak', 'hook'] });
    expect(write?.instructions).toContain('about 3 minutes');
    // the second reader is handed words alone, as before: never the sound
    expect(review?.parts.every((part) => part.kind === 'text')).toBe(true);
  });

  it('puts the workflow\'s craft inside the task, before the room\'s own rules, which no craft can undo', async () => {
    const model = scripted([peaked(LINE), pass]);
    await writeStoryHook(model, fromSound);
    const instructions = model.asks[0]?.instructions ?? '';
    expect(instructions.indexOf(CRAFT)).toBeGreaterThan(instructions.indexOf('YOUR TASK NOW'));
    expect(instructions.indexOf(CRAFT)).toBeLessThan(instructions.indexOf('THE HOOK\n'));
    expect(instructions.indexOf('THE HOOK\n')).toBeLessThan(instructions.indexOf('Answer with JSON only'));
  });

  it('keeps the line and drops a strongest moment named by lines the clip does not have', async () => {
    for (const peak of [{ from: 0, to: 2, why: '' }, { from: 3, to: 2, why: '' }, { from: 2, to: 9, why: '' }, { from: 1.5, to: 2, why: '' }, 'lines 2 to 3']) {
      const result = await writeStoryHook(scripted([peaked(LINE, peak), pass]), fromSound);
      if (!result.ok) throw new Error(result.error.kind);
      expect(result.value).toMatchObject({ hook: LINE, peak: null });
    }
  });

  it('reads the lines alone to a model that does not hear, and never hands it the sound', async () => {
    const model = scripted([peaked(LINE), pass], false);
    const result = await writeStoryHook(model, fromSound);
    expect(result.ok).toBe(true);
    expect(model.asks[0]?.parts.every((part) => part.kind === 'text')).toBe(true);
    expect(textOf(model.asks[0])).toContain('3. [6.0 to 9.5] ومحدش صدق اللي حصل بعدها');
  });

  it('asks a clip heard whole for no strongest moment, and gives it none', async () => {
    const model = scripted([draft(LINE), pass]);
    const result = await writeStoryHook(model, { clip: STORY, place: CLIP });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.peak).toBeNull();
    expect(model.asks[0]?.schema).toMatchObject({ required: ['heard', 'hook'] });
    expect(plainHook(CLIP, 'ar').peak).toBeNull();
  });
});

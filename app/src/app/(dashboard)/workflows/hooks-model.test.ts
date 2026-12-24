import { describe, expect, it } from 'vitest';

import { fail, ok, type ActionResult } from '@/lib/action-result';

import { HOOK_WAITS_MS, undrawn, writeHooks, type HookAnswer } from './hooks-model';

/** A writer that answers from a script for each story, in order, and keeps which story it was asked for. */
function scripted(answers: Record<number, Array<ActionResult<HookAnswer>>>) {
  const asked: number[] = [];
  const ask = async (n: number): Promise<ActionResult<HookAnswer>> => {
    asked.push(n);
    const next = answers[n]?.shift();
    if (!next) throw new Error(`no answer left for story ${n}`);
    return next;
  };
  return { ask, asked };
}

const line = (hook: string | null, writer = true): ActionResult<HookAnswer> => ok({ hook, language: 'ar', writer });

describe('undrawn', () => {
  it('names the clips whose render drew no line, by their numbers, and none when every one did', () => {
    expect(undrawn([{ n: 1, hooked: true }, { n: 2 }, { n: 3, hooked: true }, { n: 4 }])).toEqual([2, 4]);
    expect(undrawn([{ n: 1, hooked: true }])).toEqual([]);
  });
});

describe('writeHooks', () => {
  it('asks the writer for each story, one at a time in the run’s order, and keeps its lines', async () => {
    const { ask, asked } = scripted({ 1: [line('ساب شغله')], 2: [line(null)], 3: [line('ومحدش صدّق')] });
    const waits: number[] = [];
    const at: number[] = [];
    const written = await writeHooks([1, 2, 3], ask, async (ms) => void waits.push(ms), (index) => at.push(index));
    expect(asked).toEqual([1, 2, 3]);
    expect(written).toEqual({
      lines: [
        { n: 1, hook: 'ساب شغله', language: 'ar' },
        { n: 2, hook: null, language: 'ar' },
        { n: 3, hook: 'ومحدش صدّق', language: 'ar' },
      ],
      writer: true,
    });
    expect(waits).toEqual([]);
    expect(at).toEqual([0, 1, 2]);
  });

  it('waits on a writer that is busy and asks again, and gives the plain line once its tries are spent', async () => {
    const busy = fail('editor.err.unavailable');
    const { ask, asked } = scripted({ 1: [busy, line('ساب شغله')], 2: [busy, fail('editor.err.limit'), busy] });
    const waits: number[] = [];
    const written = await writeHooks([1, 2], ask, async (ms) => void waits.push(ms));
    expect(asked).toEqual([1, 1, 2, 2, 2]);
    expect(waits).toEqual([HOOK_WAITS_MS[0], HOOK_WAITS_MS[0], HOOK_WAITS_MS[1]]);
    expect(written.lines).toEqual([
      { n: 1, hook: 'ساب شغله', language: 'ar' },
      { n: 2, hook: null, language: 'ar' },
    ]);
  });

  it('gives the plain line at once for a refusal that waiting will not change', async () => {
    const { ask, asked } = scripted({ 1: [fail('editor.err.notReady')], 2: [fail('editor.err.blocked')] });
    const waits: number[] = [];
    const written = await writeHooks([1, 2], ask, async (ms) => void waits.push(ms));
    expect(asked).toEqual([1, 2]);
    expect(waits).toEqual([]);
    expect(written.lines.map((one) => one.hook)).toEqual([null, null]);
  });

  it('says when the organisation has no writer, so the page can say why every story took the plain line', async () => {
    const { ask } = scripted({ 1: [line(null, false)], 2: [line(null, false)] });
    expect((await writeHooks([1, 2], ask, async () => undefined)).writer).toBe(false);
  });
});

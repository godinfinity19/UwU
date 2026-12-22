import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fail, ok } from '@/lib/action-result';

import { EDITOR_LIMIT_MS, editorOverHttp } from './editor-over-http';

/**
 * The editor asked over HTTP (ADR-169): as server actions, its asks held every other action of the page while a
 * model worked. What is promised: each ask goes to its own address with what it needs, a refusal
 * is handed on, an ask no answer came to is told once and never cut off, and a page has one clip heard at a time.
 */

const words = { words: { tiktok: { caption: 'مرحبا' } }, held: {}, sensitive: [], language: 'ar' };

function editor(answer: () => Promise<Response>) {
  const asked: { address: string; init: RequestInit }[] = [];
  const troubles: unknown[][] = [];
  const fetcher = ((address: string, init: RequestInit) => {
    asked.push({ address, init });
    return answer();
  }) as unknown as typeof fetch;
  return { asked, troubles, ...editorOverHttp(fetcher, (...told) => troubles.push(told)) };
}
const json = (body: unknown, status = 200) => async (): Promise<Response> => Response.json(body, { status });
const sent = async (init: RequestInit | undefined): Promise<unknown> => JSON.parse(await (init?.body as Blob).text());

describe('the editor, asked over HTTP', () => {
  it('asks for a clip’s words at the run’s own address, and hands them back', async () => {
    const e = editor(json(ok(words)));
    expect(await e.write('r/1', 2, ['tiktok'], 'fr')).toEqual(ok(words));
    expect(e.asked[0]?.address).toBe('/api/clips/r%2F1/editor/words');
    expect(e.asked[0]?.init.method).toBe('POST');
    expect((e.asked[0]?.init.body as Blob).type).toBe('application/json');
    expect(await sent(e.asked[0]?.init)).toEqual({ clip: 2, platforms: ['tiktok'], language: 'fr' });
  });

  it('asks for a hook line, a cover’s moment and a cover, each at its own address', async () => {
    const hook = editor(json(ok({ n: 3, hook: null, language: 'ar', held: null, writer: true })));
    expect((await hook.hook('r1', 3)).ok).toBe(true);
    const moment = editor(json(ok({ atMs: 1200, face: true, smiling: true })));
    expect((await moment.pick('r1', 4)).ok).toBe(true);
    const cover = editor(json(ok({ held: 'likeness' })));
    const frame = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    expect(await cover.paint('r1', frame)).toEqual(ok({ held: 'likeness' }));

    expect([hook, moment, cover].map((one) => one.asked[0]?.address)).toEqual(['/api/clips/r1/editor/hook', '/api/clips/r1/editor/moment', '/api/clips/r1/editor/cover']);
    expect([await sent(hook.asked[0]?.init), await sent(moment.asked[0]?.init)]).toEqual([{ clip: 3 }, { clip: 4 }]);
    expect(cover.asked[0]?.init.body).toBe(frame);
  });

  it('hands a refusal on as the server said it, and tells nobody', async () => {
    const e = editor(json(fail('editor.err.limit')));
    expect(await e.write('r1', 1, ['x'])).toEqual(fail('editor.err.limit'));
    expect(e.troubles).toEqual([]);
  });

  it('says the writer could not be reached when no answer came, and tells which ask it was', async () => {
    const lost = new TypeError('Failed to fetch');
    const answers: [() => Promise<Response>, string][] = [
      [() => Promise.reject(lost), 'TypeError'],
      [async () => new Response('<html>', { status: 502 }), 'NoAnswerError'],
      [json(ok({ atMs: 'soon', face: true, smiling: true })), 'NoAnswerError'],
    ];
    for (const [answer, name] of answers) {
      const e = editor(answer);
      expect(await e.pick('r1', 1)).toEqual(fail('editor.err.unavailable'));
      expect(e.troubles.map(([asked, error]) => [asked, (error as Error).name])).toEqual([['moment', name]]);
    }
  });

  it('throws for a hook line no answer came to, so the page’s loop stops there, and tells it', async () => {
    const e = editor(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(e.hook('r1', 1)).rejects.toThrow('Failed to fetch');
    expect(e.troubles.map(([asked]) => asked)).toEqual(['hook']);
  });

  it('takes no value that is not the ask’s own for an answer', async () => {
    const cases: ['write' | 'pick' | 'paint', unknown][] = [
      ['write', { words: [], held: {}, sensitive: [], language: 'ar' }],
      ['write', { ...words, sensitive: undefined }],
      ['pick', { atMs: 1, face: 'yes', smiling: true }],
      ['paint', { image: 5 }],
      ['paint', {}],
    ];
    for (const [which, value] of cases) {
      const e = editor(json(ok(value)));
      const answer = which === 'write' ? e.write('r1', 1, ['x']) : which === 'paint' ? e.paint('r1', new Blob(['x'])) : e.pick('r1', 1);
      expect(await answer, `${which} ${JSON.stringify(value)}`).toEqual(fail('editor.err.unavailable'));
    }
    for (const value of [{ n: 1, hook: 7, language: 'ar', held: null, writer: true }, { n: 1, hook: null, language: 'ar', held: null }]) {
      await expect(editor(json(ok(value))).hook('r1', 1)).rejects.toThrow('not an answer');
    }
  });

  it('has one clip heard at a time, whatever asks for it, and a cover painted beside it', async () => {
    const open: ((answer: Response) => void)[] = [];
    const e = editor(() => new Promise((resolve) => open.push(resolve)));
    const names = (): (string | undefined)[] => e.asked.map(({ address }) => address.split('/').pop());
    const answer = (name: string, response: Response): void => open[names().indexOf(name)]?.(response);
    const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

    const first = e.write('r1', 1, ['x']);
    const second = e.pick('r1', 1);
    const third = e.hook('r1', 2);
    void e.paint('r1', new Blob(['x']));
    await settled();
    expect(names().toSorted()).toEqual(['cover', 'words']);
    answer('words', new Response('<html>', { status: 502 }));
    expect(await first).toEqual(fail('editor.err.unavailable'));
    await settled();
    // the one before it failed: the next is asked all the same
    expect(names().slice(2)).toEqual(['moment']);
    answer('moment', Response.json(fail('editor.err.limit')));
    expect(await second).toEqual(fail('editor.err.limit'));
    await settled();
    expect(names().slice(2)).toEqual(['moment', 'hook']);
    answer('hook', Response.json(fail('editor.err.limit')));
    expect(await third).toEqual(fail('editor.err.limit'));
  });

  describe('one that hangs', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('is given up on after its limit and never cut off: the server may still have the clip to take back', async () => {
      const e = editor(() => new Promise(() => undefined));
      let answer: unknown = null;
      void e.write('r1', 1, ['x']).then((said) => (answer = said));
      await vi.advanceTimersByTimeAsync(EDITOR_LIMIT_MS - 1);
      expect(answer).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(answer).toEqual(fail('editor.err.unavailable'));
      expect(e.asked[0]?.init.signal).toBeUndefined();
      expect(e.troubles).toHaveLength(1);
    });

    it('counts an ask’s time from its turn, never while it waits for the one before it', async () => {
      const e = editor(() => new Promise(() => undefined));
      const answers: unknown[] = [];
      void e.write('r1', 1, ['x']).then((said) => answers.push(said));
      void e.write('r1', 2, ['x']).then((said) => answers.push(said));
      await vi.advanceTimersByTimeAsync(EDITOR_LIMIT_MS);
      expect([answers.length, e.asked.length]).toEqual([1, 2]);
      await vi.advanceTimersByTimeAsync(EDITOR_LIMIT_MS - 1);
      expect(answers).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(answers).toHaveLength(2);
    });
  });
});

import { describe, expect, it, vi } from 'vitest';

import { keptFor } from './kept-for';

type Answer = { readonly ok: true; readonly value: string } | { readonly ok: false };

const read = (value: string) => vi.fn(async (): Promise<Answer> => ({ ok: true, value }));
const refused = () => vi.fn(async (): Promise<Answer> => ({ ok: false }));

describe('keptFor', () => {
  it('reads once and answers from what it kept until its time is up, then reads again', async () => {
    let now = 0;
    const kept = keptFor<Answer>(1000, () => now);
    const first = read('a');

    expect(await kept('en', first)).toEqual({ ok: true, value: 'a' });
    now = 999;
    expect(await kept('en', read('b'))).toEqual({ ok: true, value: 'a' });
    now = 1000;
    const again = read('c');
    expect(await kept('en', again)).toEqual({ ok: true, value: 'c' });
    expect(first).toHaveBeenCalledTimes(1);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('keeps each key apart', async () => {
    const kept = keptFor<Answer>(1000, () => 0);
    expect(await kept('en', read('english'))).toEqual({ ok: true, value: 'english' });
    expect(await kept('ar', read('arabic'))).toEqual({ ok: true, value: 'arabic' });
  });

  it('keeps no failure: the next ask reads again', async () => {
    const kept = keptFor<Answer>(1000, () => 0);
    expect(await kept('en', refused())).toEqual({ ok: false });
    const next = read('a');
    expect(await kept('en', next)).toEqual({ ok: true, value: 'a' });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('keeps no read that threw: the next ask reads again', async () => {
    const kept = keptFor<Answer>(1000, () => 0);
    await expect(kept('en', async () => Promise.reject(new Error('network')))).rejects.toThrow('network');
    expect(await kept('en', read('a'))).toEqual({ ok: true, value: 'a' });
  });

  it('shares no read on its way: whoever asks before an answer is kept reads for itself, and meets only its own failure', async () => {
    const kept = keptFor<Answer>(1000, () => 0);
    const mine = refused();
    const theirs = read('a');
    const [first, second] = await Promise.all([kept('en', mine), kept('en', theirs)]);
    expect(first).toEqual({ ok: false });
    expect(second).toEqual({ ok: true, value: 'a' });
    expect(mine).toHaveBeenCalledTimes(1);
    expect(theirs).toHaveBeenCalledTimes(1);
  });
});

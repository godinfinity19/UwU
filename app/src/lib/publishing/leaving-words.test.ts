import { describe, expect, it } from 'vitest';

import { translatorFor } from '@/lib/i18n';

import { leavingFrom, leavingWords } from './leaving-words';

/** What a removal's window says goes with it (W-170), in both languages, from the counts and from nothing counted. */

const en = translatorFor('en');
const ar = translatorFor('ar');

describe('leavingWords', () => {
  it('says nothing more when nothing waits', () => {
    expect(leavingWords(en, { cancelled: 0, atPlatform: 0 })).toBe('');
  });

  it('says what is cancelled, and what Facebook still publishes and where to delete it', () => {
    expect(leavingWords(en, { cancelled: 3, atPlatform: 1 })).toBe(
      '3 publications waiting here for their time are cancelled with it. A Reel Facebook holds for later still goes out: delete it in Facebook if it should not.',
    );
    expect(leavingWords(en, { cancelled: 1, atPlatform: 0 })).toBe('A publication waiting here for its time is cancelled with it.');
  });

  it('still says that anything waiting is cancelled when nothing could be counted', () => {
    expect(leavingWords(en, null)).toBe('Anything waiting here for its time is cancelled with it.');
  });

  it('reads the counts from the action, and nothing counted when it refused or threw', async () => {
    expect(await leavingFrom(async () => ({ ok: true, value: { cancelled: 2, atPlatform: 0 } }))).toEqual({ cancelled: 2, atPlatform: 0 });
    expect(await leavingFrom(async () => ({ ok: false, key: 'err.unexpected' }))).toBeNull();
    expect(await leavingFrom(async () => Promise.reject(new Error('Failed to find Server Action')))).toBeNull();
  });

  it('counts in Arabic as Arabic counts', () => {
    expect(leavingWords(ar, { cancelled: 2, atPlatform: 0 })).toBe('نشران ينتظران هنا موعدهما يُلغيان معه.');
    expect(leavingWords(ar, { cancelled: 0, atPlatform: 12 })).toContain('12 مقطعًا «Reel»');
  });
});

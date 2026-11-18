import { describe, expect, it } from 'vitest';

import { hashtagsIn, mentionsIn, normalizeHandle, normalizeHashtag, scheduleProblem, withHashtags } from './compose';

describe('a hashtag as a person types it', () => {
  it('drops the leading marks and the spaces around it, in any script', () => {
    expect(normalizeHashtag('#Cairo')).toBe('Cairo');
    expect(normalizeHashtag('  ##مصر ')).toBe('مصر');
    expect(normalizeHashtag('shorts_2026')).toBe('shorts_2026');
  });

  it('is refused when it holds a space or a mark, or runs past 100 letters', () => {
    expect(normalizeHashtag('two words')).toBeNull();
    expect(normalizeHashtag('#')).toBeNull();
    expect(normalizeHashtag('a-b')).toBeNull();
    expect(normalizeHashtag('x'.repeat(101))).toBeNull();
  });
});

describe('an account name as a person types it', () => {
  it('drops the @ and keeps what Instagram allows', () => {
    expect(normalizeHandle('@user.name_1')).toBe('user.name_1');
    expect(normalizeHandle(' studio ')).toBe('studio');
  });

  it('is refused with a space, another mark, or more than 30 characters', () => {
    expect(normalizeHandle('two names')).toBeNull();
    expect(normalizeHandle('a+b')).toBeNull();
    expect(normalizeHandle('a'.repeat(31))).toBeNull();
    expect(normalizeHandle('@')).toBeNull();
  });
});

describe('the words a platform is sent', () => {
  it('end with the hashtags, on a line of their own', () => {
    expect(withHashtags('Hello', ['a', 'b'])).toBe('Hello\n\n#a #b');
    expect(withHashtags('', ['a'])).toBe('#a');
    expect(withHashtags('Hello', [])).toBe('Hello');
  });

  it('never repeat a hashtag the words already hold', () => {
    expect(withHashtags('Hello #A', ['a', 'b'])).toBe('Hello #A\n\n#b');
    expect(withHashtags('#a #b', ['b'])).toBe('#a #b');
  });

  it('count their hashtags and mentions as the platform does', () => {
    expect(hashtagsIn('a #b #ج d')).toBe(2);
    expect(hashtagsIn('no tags')).toBe(0);
    expect(mentionsIn('@a hi @b.c and a@b')).toBe(2);
  });
});

describe('a scheduled time', () => {
  const now = Date.UTC(2026, 10, 17, 12, 0, 0);
  const minutes = (n: number) => now + n * 60_000;

  it('is between ten minutes and twenty-nine days ahead', () => {
    expect(scheduleProblem(minutes(11), now)).toBeNull();
    expect(scheduleProblem(minutes(29 * 24 * 60 - 1), now)).toBeNull();
  });

  it('says what is wrong with it otherwise', () => {
    expect(scheduleProblem(minutes(9), now)).toBe('tooSoon');
    expect(scheduleProblem(minutes(-5), now)).toBe('tooSoon');
    expect(scheduleProblem(minutes(29 * 24 * 60 + 1), now)).toBe('tooFar');
    expect(scheduleProblem(Number.NaN, now)).toBe('invalid');
  });
});

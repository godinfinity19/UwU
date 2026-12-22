import { describe, expect, it } from 'vitest';

import { facebookDoor, fitsStory, hashtagsIn, hasXLink, mentionsIn, normalizeHandle, normalizeHashtag, scheduleProblem, withHashtags, xWeight } from './compose';

describe('which of a Page’s doors a clip goes through (PRD-37)', () => {
  it('sends a clip of three to ninety seconds as a Reel, as the Reels publishing guide takes it', () => {
    for (const seconds of [3, 61.5, 90]) expect(facebookDoor(seconds)).toBe('reel');
  });

  it('sends a clip a Reel refuses as a Page video, up to the forty minutes Meta takes', () => {
    for (const seconds of [1, 2.9, 90.6, 180, 240, 2400]) expect(facebookDoor(seconds)).toBe('video');
  });

  it('sends nothing longer than forty minutes, shorter than a second, or of a length nobody reported', () => {
    for (const seconds of [2400.1, 0.5, null]) expect(facebookDoor(seconds)).toBeNull();
  });
});

describe('a clip’s length as a story takes it (StoryX)', () => {
  it('takes three to sixty seconds, as Meta’s Stories guide and the IG User Media reference say', () => {
    for (const seconds of [3, 30, 60]) expect(fitsStory(seconds)).toBe(true);
  });

  it('takes nothing shorter, longer, or of a length nobody reported', () => {
    for (const seconds of [2.9, 60.1, null]) expect(fitsStory(seconds)).toBe(false);
  });
});

describe('words as X weighs them (twitter-text’s rules, ADR-120)', () => {
  it('weighs Latin and Arabic letters one each, and CJK letters two', () => {
    expect(xWeight('hello')).toBe(5);
    expect(xWeight('مرحبا')).toBe(5);
    expect(xWeight('日本')).toBe(4);
  });

  it('weighs an emoji two, a flag, a keycap and a family joined into one included', () => {
    expect(xWeight('😀')).toBe(2);
    expect(xWeight('🇪🇬')).toBe(2);
    expect(xWeight('1️⃣')).toBe(2);
    expect(xWeight('👨‍👩‍👧')).toBe(2);
  });

  it('weighs every link 23 whatever its length, and a bare address no less', () => {
    expect(xWeight(`https://shop.example.com/${'a'.repeat(200)}`)).toBe(23);
    expect(xWeight('New https://x.co/abc')).toBe(4 + 23);
    expect(xWeight('shop.com')).toBe(23);
    expect(xWeight(`${'w'.repeat(40)}.com`)).toBe(44);
  });

  it('hold a link X would bill for when an address stands in them, a bare one included, and not for an email or a full stop', () => {
    for (const words of ['See https://x.co/abc', 'Order at shop.com', 'مخبز.com اطلب من']) expect(hasXLink(words)).toBe(true);
    for (const words of ['Fresh bread. Every day.', 'Write to me@shop.com', '3.5 kilos', '']) expect(hasXLink(words)).toBe(false);
    // asked twice of the same words, the answer is the same
    expect([hasXLink('shop.com'), hasXLink('shop.com')]).toEqual([true, true]);
  });
});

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

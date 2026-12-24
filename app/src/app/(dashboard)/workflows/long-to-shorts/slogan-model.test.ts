import { describe, expect, it } from 'vitest';

import { MESSAGES } from '@/lib/messages';

import { flightOf, sloganParts, sloganWords, type WordBox } from './slogan-model';

const box = (left: number, top: number, height: number, fontSize: number): WordBox => ({ left, top, height, fontSize });

describe('sloganWords', () => {
  it('parts each word from its comma, Latin or Arabic', () => {
    expect(sloganWords('Pick, convert, distribute')).toEqual([
      { word: 'Pick', comma: ',' },
      { word: 'convert', comma: ',' },
      { word: 'distribute', comma: '' },
    ]);
    expect(sloganWords(MESSAGES.ar['lts.slogan']).map((word) => word.comma)).toEqual(['،', '،', '']);
  });
});

describe('sloganParts', () => {
  it.each([
    ['en', ['Pick', 'convert', 'distribute']],
    ['ar', ['اختر', 'حوّل', 'وزّع']],
  ] as const)('marks the three words of the %s sentence in order and loses nothing of it', (locale, words) => {
    const lede = MESSAGES[locale]['lts.lede'];
    const parts = sloganParts(lede, MESSAGES[locale]['lts.slogan']);

    expect(parts.filter((part) => part.word !== null)).toEqual(words.map((text, word) => ({ text, word })));
    expect(parts.map((part) => part.text).join('')).toBe(lede);
  });

  it('keeps the sentence in one plain part when a word is not in it', () => {
    expect(sloganParts('Pick your videos', 'Pick, distribute')).toEqual([{ text: 'Pick your videos', word: null }]);
  });

  it('takes a whole word, never the start of a longer one', () => {
    expect(sloganParts('converter convert', 'convert')).toEqual([
      { text: 'converter ', word: null },
      { text: 'convert', word: 0 },
    ]);
  });
});

describe('flightOf', () => {
  it('starts a word at the size it had, centred on the line it had', () => {
    const flight = flightOf(box(100, 10, 24.75, 16.5), box(40, 8, 27.84, 24));

    expect(flight.x).toBe(60);
    expect(flight.scale).toBe(0.6875);
    expect(flight.y).toBeCloseTo(4.805);
  });

  it('takes the scale from the type sizes, not from the line heights', () => {
    const flight = flightOf(box(0, 0, 25.1875, 15.5), box(0, 0, 24.75, 16.5));

    expect(flight.scale).toBeCloseTo(0.9394, 4);
    expect(flight.y).toBeCloseTo(0.96875);
  });

  it('leaves a word where it is when its place has no size', () => {
    const from = box(100, 10, 24.75, 16.5);

    expect(flightOf(from, box(40, 8, 27.84, 0))).toEqual({ x: 0, y: 0, scale: 1 });
    expect(flightOf(from, box(40, 8, 0, 24))).toEqual({ x: 0, y: 0, scale: 1 });
  });
});

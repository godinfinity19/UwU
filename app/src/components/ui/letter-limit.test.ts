import { describe, expect, it } from 'vitest';

import { fitToLimit, lettersToThrow, meterState, nearAt } from './letter-limit';

describe('a field with a hard limit', () => {
  it('keeps everything that fits', () => {
    expect(fitToLimit('hello', 10)).toEqual({ kept: 'hello', cut: '' });
    expect(fitToLimit('0123456789', 10)).toEqual({ kept: '0123456789', cut: '' });
  });

  it('throws out what runs past the limit, from the end', () => {
    expect(fitToLimit('Shipping on Friday!', 11)).toEqual({ kept: 'Shipping on', cut: ' Friday!' });
  });

  it('never cuts a letter made of two code units in half', () => {
    // "ab" then a smiling face (two code units): a limit of 3 lands inside the face, which goes whole
    expect(fitToLimit('ab😀c', 3)).toEqual({ kept: 'ab', cut: '😀c' });
    expect(fitToLimit('ab😀c', 4)).toEqual({ kept: 'ab😀', cut: 'c' });
  });

  it('keeps nothing when its limit is nothing', () => {
    expect(fitToLimit('abc', 0)).toEqual({ kept: '', cut: 'abc' });
  });
});

describe('the meter', () => {
  it('warns at ten letters left, or a twentieth of a long limit', () => {
    expect(nearAt(60)).toBe(10);
    expect(nearAt(100)).toBe(10);
    expect(nearAt(2200)).toBe(110);
  });

  it('is calm, then near, then full', () => {
    expect(meterState(40, 60)).toBe('calm');
    expect(meterState(50, 60)).toBe('near');
    expect(meterState(59, 60)).toBe('near');
    expect(meterState(60, 60)).toBe('full');
    expect(meterState(75, 60)).toBe('full');
  });
});

describe('the letters a refusal throws', () => {
  it('leave the spaces behind and stop at a handful', () => {
    expect(lettersToThrow(' tell everyone')).toEqual(['t', 'e', 'l', 'l', 'e', 'v', 'e', 'r', 'y', 'o', 'n', 'e']);
    expect(lettersToThrow('x'.repeat(100))).toHaveLength(24);
  });

  it('throw an Arabic letter or a face whole', () => {
    expect(lettersToThrow('سلام 😀')).toEqual(['س', 'ل', 'ا', 'م', '😀']);
  });
});

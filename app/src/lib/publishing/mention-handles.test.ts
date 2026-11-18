import { describe, expect, it } from 'vitest';

import { handlesIn, insertMention, matching, mentionAt, rankHandles } from './mention-handles';

describe('the handles in a text', () => {
  it('are read where they stand, in order', () => {
    expect(handlesIn('Thanks @nour_adel and @omar.said for the review, @maya')).toEqual(['nour_adel', 'omar.said', 'maya']);
  });

  it('are never part of an email address', () => {
    expect(handlesIn('write to support@uwumat9.com or @uwumat9')).toEqual(['uwumat9']);
  });

  it('leave a trailing dot out, and refuse what is too long', () => {
    expect(handlesIn('Follow @uwumat9.')).toEqual(['uwumat9']);
    expect(handlesIn(`@${'a'.repeat(31)}`)).toEqual([]);
  });

  it('are read beside Arabic words', () => {
    expect(handlesIn('شكرًا @nour على المراجعة')).toEqual(['nour']);
  });
});

describe('the suggestions', () => {
  it('put the workspace own accounts first, then the most used', () => {
    const ranked = rankHandles(['with @maya', 'with @maya and @omar', 'again @omar', 'and @omar'], ['@uwumat9']);
    expect(ranked.map((row) => row.handle)).toEqual(['uwumat9', 'omar', 'maya']);
    expect(ranked[1]).toEqual({ handle: 'omar', uses: 3, own: false });
  });

  it('count a handle once a text, whatever its letters case', () => {
    expect(rankHandles(['@Nour and @nour'], [])).toEqual([{ handle: 'Nour', uses: 1, own: false }]);
  });

  it('keep those that start with what is typed', () => {
    const rows = rankHandles(['@nour @noah @omar'], []);
    expect(matching(rows, 'no').map((row) => row.handle)).toEqual(['noah', 'nour']);
    expect(matching(rows, '')).toHaveLength(3);
  });
});

describe('the mention being typed', () => {
  it('is found where the caret is', () => {
    expect(mentionAt('Thanks @no', 10)).toEqual({ query: 'no', start: 7 });
    expect(mentionAt('@', 1)).toEqual({ query: '', start: 0 });
  });

  it('is not an email address or a finished word', () => {
    expect(mentionAt('mail me@ex', 10)).toBeNull();
    expect(mentionAt('Thanks @nour ', 13)).toBeNull();
  });

  it('is replaced by the chosen handle and a space, with the caret after them', () => {
    expect(insertMention('Thanks @no for it', 7, 10, 'nour')).toEqual({ text: 'Thanks @nour for it', caret: 13 });
    expect(insertMention('@', 0, 1, 'uwumat9')).toEqual({ text: '@uwumat9 ', caret: 9 });
  });
});

import { describe, expect, it } from 'vitest';

import { readAnswer } from './answer';

/**
 * Whisper's answer, read a word at a time (ISSUES BUG-100). Cloudflare's schema promises `text` alone, so one word
 * without its time is dropped and the rest is kept; an answer that lost more than a few is refused, with what was wrong
 * with it and never a word of what was said.
 */

type Word = { word?: unknown; start?: unknown; end?: unknown };

const SAID = 'سر';
/** As many good words as asked for, one a second. */
const goodWords = (count: number): Word[] => Array.from({ length: count }, (_, i) => ({ word: ` ${SAID}`, start: i, end: i + 0.5 }));
const answerOf = (words: unknown, rest: Record<string, unknown> = {}) => ({ transcription_info: { duration: 600 }, text: SAID, segments: [{ text: SAID, words }], ...rest });

const BROKEN: readonly (readonly [string, Word, string])[] = [
  ['no start', { word: SAID, end: 1 }, 'start'],
  ['a start that is null', { word: SAID, start: null, end: 1 }, 'start'],
  ['a start under zero', { word: SAID, start: -0.02, end: 1 }, '-0.02'],
  ['an end before its start', { word: SAID, start: 2, end: 1 }, 'end'],
  ['an end past the sound', { word: SAID, start: 599, end: 640.5 }, '640.5'],
  ['no word', { start: 1, end: 2 }, 'word'],
  ['a word far longer than any', { word: SAID.repeat(101), start: 1, end: 2 }, 'word'],
];

describe('readAnswer', () => {
  it.each(BROKEN)('drops a word with %s, keeps the rest, and says what was wrong', (_, broken, says) => {
    const read = readAnswer(answerOf([...goodWords(100), broken]));
    expect(read).toMatchObject({ ok: true, value: { seconds: 600 } });
    if (!read.ok) return;
    expect(read.value.words).toHaveLength(100);
    expect(read.value.dropped).toContain('1 of 101 words');
    expect(read.value.dropped).toContain(says);
    expect(read.value.dropped).not.toContain(SAID);
  });

  it('says nothing was dropped when every word was read', () => {
    const read = readAnswer(answerOf(goodWords(2)));
    expect(read).toEqual({ ok: true, value: { seconds: 600, words: [{ w: ` ${SAID}`, t0: 0, t1: 0.5 }, { w: ` ${SAID}`, t0: 1, t1: 1.5 }] } });
    expect(read.ok && 'dropped' in read.value).toBe(false);
  });

  it('refuses an answer that lost more than one word in twenty', () => {
    const broken = (count: number): Word[] => Array.from({ length: count }, () => ({ word: SAID, start: null, end: 1 }));
    expect(readAnswer(answerOf([...goodWords(95), ...broken(5)]))).toMatchObject({ ok: true });
    const refused = readAnswer(answerOf([...goodWords(94), ...broken(6)]));
    expect(refused).toMatchObject({ ok: false });
    expect(!refused.ok && refused.detail).toContain('6 of 100 words');
  });

  it('forgives a few in a chunk that holds hardly any', () => {
    const broken = { word: SAID, start: null, end: 1 };
    expect(readAnswer(answerOf([...goodWords(1), broken, broken, broken]))).toMatchObject({ ok: true });
    expect(readAnswer(answerOf([...goodWords(1), broken, broken, broken, broken]))).toMatchObject({ ok: false });
  });

  it.each([null, undefined])('counts the words of a segment that came without their times (%s)', (words) => {
    const wordless = { text: `${SAID} ${SAID}  ${SAID} ${SAID}`, words };
    const read = readAnswer({ text: SAID, segments: [{ text: SAID, words: goodWords(100) }, wordless] });
    expect(read.ok && read.value.dropped).toContain('4 of 104 words');
    expect(readAnswer({ text: SAID, segments: [wordless] })).toMatchObject({ ok: false });
  });

  it.each([[{ text: '' }], [{ text: ' \n', segments: null }], [{ text: '', segments: [] }], [{ text: '', segments: [{ text: '', words: null }] }]])(
    'hears nothing in a sound nobody speaks in: %j',
    (answer) => {
      expect(readAnswer(answer)).toEqual({ ok: true, value: { seconds: 0, words: [] } });
    },
  );

  it('keeps the words when the length named is not one, and takes the last word’s end for it', () => {
    for (const info of [null, { duration: null }, { duration: -1 }, 'none']) {
      expect(readAnswer(answerOf(goodWords(3), { transcription_info: info }))).toMatchObject({ ok: true, value: { seconds: 2.5 } });
    }
  });

  it.each([
    ['nothing', null, 'expected object'],
    ['an object of something else', { error: SAID }, 'neither text nor segments'],
    ['words that belong to no segment', { text: SAID, segments: [] }, 'text without'],
    ['words with no segments', { text: SAID }, 'segments'],
    ['segments that are not a list', { text: SAID, segments: SAID }, 'segments'],
    ['a segment that is not one', { text: SAID, segments: [SAID, SAID, SAID, SAID] }, 'expected object'],
  ])('refuses %s, and says where without a word of it', (_, answer, says) => {
    const read = readAnswer(answer);
    expect(read).toMatchObject({ ok: false });
    if (read.ok) return;
    expect(read.detail).toContain(says);
    expect(read.detail).not.toContain(SAID);
  });

  it('keeps what it says short, however many ways an answer is broken', () => {
    const broken = Array.from({ length: 500 }, (_, i): Word => ({ word: SAID, start: -i - 0.5, end: 1 }));
    const read = readAnswer(answerOf(broken));
    expect(!read.ok && read.detail.length).toBeLessThan(400);
  });
});

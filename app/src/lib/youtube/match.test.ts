import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { FileFacts } from '@/lib/templates/content-repost/find';

import { DURATION_TOLERANCE_MS, fileTitleKeys, judgePage, matchKind, type MatchKind } from './match';

/**
 * Which video of a channel a file the owner brought is: the original by its very size, a Studio download by its
 * length and by the title in its name, and nothing on a title that only looks alike.
 */

const ORIGINAL_BYTES = 557_527_145;
const COPY_BYTES = 387_627_658;
const COPY_MS = 2_776_131;
const TITLE = 'اختبار | عنوان تجريبي | مثال #tag';
/** YouTube Studio's download of `TITLE`: the characters a file name may not hold come out as underscores. */
const NAME = 'اختبار _ عنوان تجريبي _ مثال #tag.mp4';

const video = { title: TITLE, sizeBytes: ORIGINAL_BYTES, durationMs: 2_777_000 };
const copy = (name: string = NAME): FileFacts => ({ name, sizeBytes: COPY_BYTES, durationMs: COPY_MS });

describe('matchKind', () => {
  it('knows the original file by its very size, whatever its name or its length', () => {
    expect(matchKind({ name: 'anything.mp4', sizeBytes: ORIGINAL_BYTES, durationMs: null }, video)).toBe('size');
    expect(matchKind({ name: 'other.mov', sizeBytes: ORIGINAL_BYTES, durationMs: 1 }, { ...video, durationMs: null })).toBe('size');
  });

  it('knows a Studio copy by its length and by the title in its file name, a second download’s number set aside', () => {
    expect(matchKind(copy(), video)).toBe('studio');
    expect(matchKind(copy(NAME.replace('.mp4', ' (1).mp4')), video)).toBe('studio');
    expect(matchKind(copy(), { ...video, sizeBytes: null })).toBe('studio');
  });

  it('calls a file of the same length under another title only as long', () => {
    expect(matchKind(copy(), { ...video, title: 'اختبار | عنوان آخر | مثال #tag' })).toBe('length');
    expect(matchKind(copy('holiday.mp4'), video)).toBe('length');
  });

  it('matches nothing more than a second apart, and a second apart still', () => {
    expect(matchKind(copy(), { ...video, durationMs: COPY_MS + 1_001 })).toBeNull();
    expect(matchKind(copy(), { ...video, durationMs: COPY_MS - 1_001 })).toBeNull();
    expect(matchKind(copy(), { ...video, durationMs: COPY_MS + 1_000 })).toBe('studio');
    expect(matchKind(copy(), { ...video, durationMs: COPY_MS - 1_000 })).toBe('studio');
  });

  it('matches nothing of another size when either length cannot be read', () => {
    expect(matchKind({ ...copy(), durationMs: null }, video)).toBeNull();
    expect(matchKind(copy(), { ...video, durationMs: null })).toBeNull();
    expect(matchKind(copy(), { ...video, sizeBytes: null, durationMs: null })).toBeNull();
  });

  it('never matches by name a title with no letter or digit', () => {
    expect(matchKind(copy('🎉 | ~.mp4'), { ...video, title: '🎉 | ~' })).toBe('length');
    expect(matchKind(copy('.mp4'), { ...video, title: '' })).toBe('length');
  });

  it('allows the same gap the media service allows the file that comes in', () => {
    const verifyPy = readFileSync(fileURLToPath(new URL('../../../../addons/media/uwu_media/clips/verify.py', import.meta.url)), 'utf8');
    expect(verifyPy).toMatch(/^MOST_DURATION_GAP_MS = 1000$/m);
    expect(DURATION_TOLERANCE_MS).toBe(1000);
  });
});

describe('fileTitleKeys', () => {
  it('reads a file name without its extension, with and without the number a second download adds', () => {
    expect(fileTitleKeys('A Talk (2).MP4')).toEqual(['atalk2', 'atalk']);
    expect(fileTitleKeys('a_talk.mp4')).toEqual(['atalk']);
    expect(fileTitleKeys('.mp4')).toEqual([]);
  });
});

describe('judgePage', () => {
  const on = (id: string, match: MatchKind | null) => ({ video: id, match });
  const nothing: { readonly studio: readonly string[]; readonly length: boolean } = { studio: [], length: false };

  it('takes the one video of the very size at once, whatever else the list holds', () => {
    expect(judgePage([on('a', 'studio'), on('b', 'size'), on('c', 'length')], nothing, false)).toEqual({ kind: 'found', video: 'b' });
    expect(judgePage([on('b', 'size')], { studio: ['a', 'z'], length: true }, true)).toEqual({ kind: 'found', video: 'b' });
  });

  it('refuses two videos of the very size', () => {
    for (const last of [false, true]) {
      expect(judgePage([on('a', 'size'), on('b', 'size')], nothing, last)).toEqual({ kind: 'refused', why: 'many' });
    }
  });

  it('goes on with what it carried while pages are left, since a later size may settle it', () => {
    expect(judgePage([on('b', 'studio'), on('c', null), on('d', 'length')], { studio: ['a'], length: false }, false)).toEqual({
      kind: 'go-on',
      carried: { studio: ['a', 'b'], length: true },
    });
    expect(judgePage([on('x', null)], { studio: [], length: true }, false)).toEqual({ kind: 'go-on', carried: { studio: [], length: true } });
  });

  it('keeps at most two Studio matches, which are already too many', () => {
    expect(judgePage([on('b', 'studio'), on('c', 'studio')], { studio: ['a'], length: false }, false)).toEqual({
      kind: 'go-on',
      carried: { studio: ['a', 'b'], length: false },
    });
  });

  it('takes the one Studio match of the whole list, over videos that are only as long', () => {
    expect(judgePage([on('x', null)], { studio: ['a'], length: true }, true)).toEqual({ kind: 'found', video: 'a' });
    expect(judgePage([on('a', 'studio'), on('b', 'length')], nothing, true)).toEqual({ kind: 'found', video: 'a' });
  });

  it('refuses two Studio matches at the end of the list', () => {
    expect(judgePage([on('b', 'studio')], { studio: ['a'], length: false }, true)).toEqual({ kind: 'refused', why: 'many' });
  });

  it('says a length alone is not enough, from this page or an earlier one', () => {
    expect(judgePage([on('a', 'length')], nothing, true)).toEqual({ kind: 'refused', why: 'length' });
    expect(judgePage([on('x', null)], { studio: [], length: true }, true)).toEqual({ kind: 'refused', why: 'length' });
  });

  it('refuses a list where nothing fits', () => {
    expect(judgePage([], nothing, true)).toEqual({ kind: 'refused', why: 'none' });
    expect(judgePage([on('a', null)], nothing, true)).toEqual({ kind: 'refused', why: 'none' });
  });
});

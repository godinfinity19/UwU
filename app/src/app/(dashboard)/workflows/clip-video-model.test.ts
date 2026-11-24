import { describe, expect, it } from 'vitest';

import { translatorFor } from '@/lib/i18n';

import { playFaceOf, positionWords } from './clip-video-model';

describe('the play button of a clip', () => {
  it('offers to play a clip that waits, to pause one that plays, and to play again one that ended', () => {
    expect(playFaceOf({ playing: false, ended: false, waiting: false })).toEqual({ icon: 'play', label: 'clips.player.play', busy: false });
    expect(playFaceOf({ playing: true, ended: false, waiting: false })).toEqual({ icon: 'pause', label: 'clips.player.pause', busy: false });
    expect(playFaceOf({ playing: false, ended: true, waiting: false })).toEqual({ icon: 'refresh', label: 'clips.player.replay', busy: false });
  });

  it('turns while a playing clip waits for its next frames, and still offers to pause it', () => {
    expect(playFaceOf({ playing: true, ended: false, waiting: true })).toEqual({ icon: 'spinner', label: 'clips.player.pause', busy: true });
  });

  it('offers to play a stopped clip whatever its loading, since only a playing clip can be kept waiting', () => {
    expect(playFaceOf({ playing: false, ended: false, waiting: true })).toEqual({ icon: 'play', label: 'clips.player.play', busy: false });
  });
});

describe('the place in a clip, in words', () => {
  const en = translatorFor('en');
  const ar = translatorFor('ar');

  it('says where the clip is and how long it is, as a screen reader says a time, in both languages', () => {
    expect(positionWords(en, 'en', { at: 85.7, total: 125, moving: false })).toBe('1 minute 25 seconds of 2 minutes 5 seconds');
    expect(positionWords(ar, 'ar', { at: 85.7, total: 125, moving: false })).toBe('دقيقة و25 ثانية، وطول المقطع دقيقتان و5 ثوان');
  });

  it('says only where the clip is while the person moves through it, so the length is not repeated at every step', () => {
    expect(positionWords(en, 'en', { at: 45, total: 125, moving: true })).toBe('45 seconds');
  });

  it('counts the whole seconds the clock shows, never a second ahead of it', () => {
    expect(positionWords(en, 'en', { at: 59.6, total: 180, moving: true })).toBe('59 seconds');
  });

  it('never places the clip past its end', () => {
    expect(positionWords(en, 'en', { at: 130, total: 125, moving: false })).toBe('2 minutes 5 seconds of 2 minutes 5 seconds');
  });

  it('says no length while the clip has not told its own', () => {
    expect(positionWords(en, 'en', { at: 0, total: 0, moving: false })).toBe('0 seconds');
  });
});

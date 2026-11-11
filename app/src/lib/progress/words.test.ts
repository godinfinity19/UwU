import { describe, expect, it } from 'vitest';

import { translatorFor } from '@/lib/i18n';

import { drawProgress, keepProgress, type Stage } from './model';
import { isNamedStage, progressWords, stageName, stoppedWords, timeLeft } from './words';

const en = translatorFor('en');
const ar = translatorFor('ar');

const RECEIVED = '2026-11-11T19:00:00.000Z';
const AT = Date.parse(RECEIVED);
const ENCODE: Stage = { id: 'encode', expected: 36, state: 'running', fraction: 0.46, elapsed: 17.1 };
const CHECK: Stage[] = [
  { id: 'tools', expected: 2, state: 'done', elapsed: 1.2 },
  { id: 'space', expected: 1, state: 'done', elapsed: 0.3 },
  ENCODE,
  { id: 'decode', expected: 8, state: 'pending' },
  { id: 'save', expected: 1, state: 'pending' },
];
const pictureOf = (stages: Stage[], secondsLater = 0) => drawProgress(keepProgress(null, { seq: 1, stages }, RECEIVED), AT + secondsLater * 1000);

describe('a stage in words', () => {
  it('names a stage this build knows, in the reader’s language', () => {
    expect(stageName(en, ENCODE)).toBe('Measuring video encoding speed');
    expect(stageName(ar, ENCODE)).toBe('قياس سرعة ترميز الفيديو');
  });

  it('says which item a stage is on when it works through several', () => {
    expect(stageName(en, { ...ENCODE, n: 2, of: 3 })).toBe('Measuring video encoding speed (2 of 3)');
    expect(stageName(ar, { ...ENCODE, n: 2, of: 3 })).toBe('قياس سرعة ترميز الفيديو (2 من 3)');
  });

  it('has no name for a stage it does not know, whatever the name is', () => {
    for (const id of ['upscale', 'constructor', 'toString', '__proto__']) {
      expect(isNamedStage(id)).toBe(false);
      expect(stageName(en, { id, expected: 5, state: 'running' })).toBeNull();
    }
    expect(stageName(en, null)).toBeNull();
  });
});

describe('the time left in words', () => {
  it('rounds up to the minute, and turns to hours past an hour and a half', () => {
    expect(timeLeft(en, null)).toBeNull();
    expect(timeLeft(en, 59)).toBe('Less than a minute left');
    expect(timeLeft(en, 60)).toBe('About 1 min left');
    expect(timeLeft(en, 61)).toBe('About 2 min left');
    expect(timeLeft(en, 90 * 60)).toBe('About 90 min left');
    expect(timeLeft(en, 91 * 60)).toBe('About 2 h left');
  });

  it('counts the way Arabic counts', () => {
    expect(timeLeft(ar, 59)).toBe('باقي أقل من دقيقة');
    expect(timeLeft(ar, 60)).toBe('باقي نحو دقيقة');
    expect(timeLeft(ar, 2 * 60)).toBe('باقي نحو دقيقتين');
    expect(timeLeft(ar, 5 * 60)).toBe('باقي نحو 5 دقائق');
    expect(timeLeft(ar, 15 * 60)).toBe('باقي نحو 15 دقيقة');
    expect(timeLeft(ar, 91 * 60)).toBe('باقي نحو ساعتين');
    expect(timeLeft(ar, 6 * 60 * 60)).toBe('باقي نحو 6 ساعات');
    expect(timeLeft(ar, 15 * 60 * 60)).toBe('باقي نحو 15 ساعة');
    expect(timeLeft(ar, 100 * 60 * 60)).toBe('باقي نحو 100 ساعة'); // a hundred takes the singular again
  });
});

describe('the line under a bar', () => {
  it('says where the run is, what it is doing and how long is left', () => {
    // 54% of the stage at its own pace is 20 s, then 9 s of stages ahead
    expect(progressWords(en, pictureOf(CHECK))).toEqual(['Stage 3 of 5', 'Measuring video encoding speed', 'Less than a minute left']);
    expect(progressWords(ar, pictureOf(CHECK))).toEqual(['المرحلة 3 من 5', 'قياس سرعة ترميز الفيديو', 'باقي أقل من دقيقة']);
  });

  it('says the server has gone quiet instead of guessing a time', () => {
    expect(progressWords(en, pictureOf(CHECK, 45))).toEqual(['Stage 3 of 5', 'Measuring video encoding speed', 'No word from the server for a while']);
  });

  it('says only that a run is waiting before it starts', () => {
    expect(progressWords(en, pictureOf(CHECK.map((stage) => ({ id: stage.id, expected: stage.expected, state: 'pending' }))))).toEqual(['Waiting for its turn']);
  });

  it('still counts a stage it cannot name', () => {
    const stages: Stage[] = [{ id: 'upscale', expected: 200, state: 'running', fraction: 0.5, elapsed: 100 }, { id: 'save', expected: 1, state: 'pending' }];
    expect(progressWords(en, pictureOf(stages))).toEqual(['Stage 1 of 2', 'About 2 min left']);
  });
});

describe('where a failed run stopped', () => {
  it('names the stage and its place', () => {
    const failed = CHECK.map((stage) => (stage === ENCODE ? { ...ENCODE, state: 'failed' as const, fraction: 0.3 } : stage));
    expect(stoppedWords(en, pictureOf(failed))).toEqual(['Stopped at stage 3 of 5', 'Measuring video encoding speed']);
    expect(stoppedWords(ar, pictureOf(failed))).toEqual(['توقّف عند المرحلة 3 من 5', 'قياس سرعة ترميز الفيديو']);
  });

  it('says nothing for a run that did not fail in a stage', () => {
    expect(stoppedWords(en, pictureOf(CHECK))).toEqual([]);
  });
});

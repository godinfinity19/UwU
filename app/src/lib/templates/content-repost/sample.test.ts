import { describe, expect, it } from 'vitest';

import { sampleOf, type Sample } from './sample';

/**
 * The sample an install keeps in its config: read whole or not at all, so nothing half written is ever offered or
 * started. No code writes it; an operator does, by hand, which is why every wrong shape is tried here.
 */

const sample: Sample = {
  videoId: 'sampleVid01',
  accountId: 'a0000000-0000-4000-8000-000000000003',
  fileName: 'sample.mp4',
  fileSizeBytes: 734_003_200,
  durationMs: 1_812_345,
};

describe('sampleOf', () => {
  it('reads the sample of a config, and leaves whatever else is written there', () => {
    expect(sampleOf({ sample, other: true })).toEqual(sample);
    expect(sampleOf({ sample: { ...sample, note: 'for the operator' } })).toEqual(sample);
    expect(sampleOf({ sample: { ...sample, durationMs: null } })).toEqual({ ...sample, durationMs: null });
  });

  it('takes an account id as Postgres stores one, whatever version it carries', () => {
    const accountId = '00000000-0000-0000-0000-000000000001';
    expect(sampleOf({ sample: { ...sample, accountId } })?.accountId).toBe(accountId);
  });

  it.each([
    ['no config', undefined],
    ['null', null],
    ['an empty config', {}],
    ['a word', 'sample'],
    ['a list', [sample]],
    ['a sample not under its name', sample],
    ['a sample of null', { sample: null }],
  ])('finds none in %s', (_name, config) => {
    expect(sampleOf(config)).toBeNull();
  });

  it.each([
    ['a video id of another length', { videoId: 'sampleVid0' }],
    ['a video id with a character no id has', { videoId: 'sampleVid/1' }],
    ['an account that is not an id', { accountId: 'my channel' }],
    ['no file name', { fileName: '' }],
    ['a file name past 200 characters', { fileName: 'x'.repeat(201) }],
    ['a size of zero', { fileSizeBytes: 0 }],
    ['a size written as text', { fileSizeBytes: '734003200' }],
    ['a size with a fraction', { fileSizeBytes: 1.5 }],
    ['a length of zero', { durationMs: 0 }],
    ['a length left out, which is not null', { durationMs: undefined }],
  ])('reads none with %s', (_name, wrong) => {
    expect(sampleOf({ sample: { ...sample, ...wrong } })).toBeNull();
  });
});

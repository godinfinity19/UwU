import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { CLIPS_PER_RUN_MAX, isClipNumber } from './limits';

/** A file of the repository, as written. */
const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');

describe('the most clips of one run', () => {
  it.each([
    ['supabase/migrations/0020_publishing.sql', /check \(clip_number between 1 and (\d+)\)/],
    ['supabase/migrations/0029_pipeline_drafts.sql', /check \(clip between 1 and (\d+)\)/],
  ])('is the one %s keeps', (path, check) => {
    expect(Number(read(path).match(check)?.[1])).toBe(CLIPS_PER_RUN_MAX);
  });

  it('is the one the media service names a run’s files by', () => {
    const named = [...read('addons/media/uwu_media/runs.py').matchAll(/^(?:OUT|LENT|HANDED)_FILE = re\.compile\(r'clip-\[1-(\d)\]/gm)];
    expect(named.map((match) => Number(match[1]))).toEqual([CLIPS_PER_RUN_MAX, CLIPS_PER_RUN_MAX, CLIPS_PER_RUN_MAX]);
  });

  it('fits the one digit a file’s name gives a clip', () => {
    expect(CLIPS_PER_RUN_MAX).toBeLessThanOrEqual(9);
    expect([0, 1, CLIPS_PER_RUN_MAX, CLIPS_PER_RUN_MAX + 1, 1.5, '1'].map(isClipNumber)).toEqual([false, true, true, false, false, false]);
  });
});

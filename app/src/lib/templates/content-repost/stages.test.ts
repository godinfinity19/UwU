import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isNamedStage } from '@/lib/progress/words';

import { CLIPS_STAGES, isClipsProgress } from './stages';

/** The media service's own list (`addons/media/uwu_media/kinds/clips.py`), read as written. */
function serviceStages(): string[] {
  const source = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/kinds/clips.py', import.meta.url)), 'utf8');
  const tuple = /^STAGES = \(([^)]*)\)/m.exec(source)?.[1] ?? '';
  return [...tuple.matchAll(/'([a-z-]+)'/g)].map((found) => found[1] ?? '');
}

describe('the stages of a clips run', () => {
  it('are the media service’s, in its order', () => {
    expect(serviceStages()).toEqual([...CLIPS_STAGES]);
  });

  it('each have a name the pages can say', () => {
    for (const id of CLIPS_STAGES) expect(isNamedStage(id)).toBe(true);
  });

  it('tell a clips run from a server check by its first stage, and take a run with no report for clips', () => {
    expect(isClipsProgress({ stages: [{ id: 'fetch-info' }, { id: 'pick' }] })).toBe(true);
    expect(isClipsProgress({ stages: [{ id: 'tools' }, { id: 'space' }] })).toBe(false);
    expect(isClipsProgress({ stages: [] })).toBe(false);
    expect(isClipsProgress(null)).toBe(true);
  });
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isNamedStage } from '@/lib/progress/words';

import { CLIPS_STAGES, isClipsProgress, OWNER_FILE_STAGES } from './stages';

/** A list of the media service's (`addons/media/uwu_media/kinds/<file>`), read as written. */
function serviceStages(file = 'clips.py'): string[] {
  const source = readFileSync(fileURLToPath(new URL(`../../../../../addons/media/uwu_media/kinds/${file}`, import.meta.url)), 'utf8');
  const tuple = /^STAGES = \(([^)]*)\)/m.exec(source)?.[1] ?? '';
  return [...tuple.matchAll(/'([a-z-]+)'/g)].map((found) => found[1] ?? '');
}

describe('the stages of a clips run', () => {
  it('are the media service’s, in its order', () => {
    expect(serviceStages()).toEqual([...CLIPS_STAGES]);
  });

  it('of a run on its owner’s file are the media service’s for that lane, in its order (ADR-173)', () => {
    expect(serviceStages('owner_file.py')).toEqual([...OWNER_FILE_STAGES]);
  });

  it('each have a name the pages can say', () => {
    for (const id of [...CLIPS_STAGES, ...OWNER_FILE_STAGES]) expect(isNamedStage(id)).toBe(true);
  });

  it('tell a clips run from a server check by its first stage, and take a run with no report for clips', () => {
    expect(isClipsProgress({ stages: [{ id: 'fetch-info' }, { id: 'pick' }] })).toBe(true);
    expect(isClipsProgress({ stages: [{ id: 'receive' }, { id: 'hear' }] })).toBe(true);
    expect(isClipsProgress({ stages: [{ id: 'tools' }, { id: 'space' }] })).toBe(false);
    expect(isClipsProgress({ stages: [] })).toBe(false);
    expect(isClipsProgress(null)).toBe(true);
  });
});

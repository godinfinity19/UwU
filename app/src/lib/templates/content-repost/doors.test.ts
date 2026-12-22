import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DOOR_ORDER, DOOR_REGISTRY, doorState } from './doors';

describe('how a YouTube video’s own file reaches the run (ADR-173)', () => {
  it('lists every door once, under its own key, and answers each with its own state', () => {
    expect([...DOOR_ORDER].sort()).toEqual(Object.keys(DOOR_REGISTRY).sort());
    for (const id of DOOR_ORDER) {
      expect(DOOR_REGISTRY[id].id).toBe(id);
      expect(doorState(id)).toBe(DOOR_REGISTRY[id].state);
    }
  });

  it('offers the upload first: the one door of Phase 1', () => {
    expect(DOOR_ORDER[0]).toBe('upload');
  });

  it('opens the upload only with the run’s route that takes the file in place (YT-4)', () => {
    expect(existsSync(fileURLToPath(new URL('../../../app/api/clips/[run]/source/route.ts', import.meta.url)))).toBe(true);
    expect(doorState('upload')).toBe('built');
  });

  it('keeps the doors of Phase 2 locked: a cloud folder and a Takeout archive are not built', () => {
    expect(doorState('cloud-folder')).toBe('soon');
    expect(doorState('takeout')).toBe('soon');
  });
});

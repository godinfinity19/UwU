import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DOOR_ORDER, DOOR_REGISTRY, doorState } from './doors';
import { YOUTUBE_TAKES } from './sources';

describe('how a YouTube video’s own file reaches the run (ADR-173)', () => {
  it('lists every door once, under its own key, and answers each with its own state', () => {
    expect([...DOOR_ORDER].sort()).toEqual(Object.keys(DOOR_REGISTRY).sort());
    for (const id of DOOR_ORDER) {
      expect(DOOR_REGISTRY[id].id).toBe(id);
      expect(doorState(id)).toBe(DOOR_REGISTRY[id].state);
    }
  });

  it('offers the upload as the first built door: the one door of Phase 1', () => {
    expect(DOOR_ORDER.find((id) => doorState(id) === 'built')).toBe('upload');
  });

  it('lists the automatic way first, and keeps it locked', () => {
    expect(DOOR_ORDER[0]).toBe('automatic');
    expect(doorState('automatic')).toBe('soon');
  });

  // The conductor still stops every job of a run that takes its owner's file (`lib/automation/conductor.ts`),
  // so the automatic way cannot open over that stop. Whoever builds the way replaces this test.
  it('does not open the automatic way while automations are still stopped', () => {
    expect(doorState('automatic') === 'built' && YOUTUBE_TAKES === 'owner-file').toBe(false);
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

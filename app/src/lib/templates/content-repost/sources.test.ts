import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { SOURCE_ORDER, SOURCE_REGISTRY, sourceState } from './sources';

/** Where the media service keeps what fetches a source (`addons/media/uwu_media/clips/<module>.py`). */
const moduleOf = (name: string): string => fileURLToPath(new URL(`../../../../../addons/media/uwu_media/clips/${name}.py`, import.meta.url));

const ENTRIES = SOURCE_ORDER.map((id) => SOURCE_REGISTRY[id]);

describe('where a long video can come from, checked against the media service', () => {
  it('has a source that works and one that does not yet (so neither check below is vacuous)', () => {
    expect(ENTRIES.some((entry) => entry.state === 'built')).toBe(true);
    expect(ENTRIES.some((entry) => entry.state === 'soon')).toBe(true);
  });

  it.each(ENTRIES.filter((entry) => entry.state === 'built').map((entry) => [entry.id, entry.module]))(
    'built "%s": the service has clips/%s.py to fetch it',
    (_id, module) => {
      expect(existsSync(moduleOf(module))).toBe(true);
    },
  );

  it.each(ENTRIES.filter((entry) => entry.state === 'soon').map((entry) => [entry.id, entry.module]))(
    'soon "%s": the service has no clips/%s.py yet. If it does, flip the entry to built',
    (_id, module) => {
      expect(existsSync(moduleOf(module))).toBe(false);
    },
  );

  it('lists every source once, under its own key, and answers each with its own state', () => {
    expect([...SOURCE_ORDER].sort()).toEqual(Object.keys(SOURCE_REGISTRY).sort());
    for (const id of SOURCE_ORDER) {
      expect(SOURCE_REGISTRY[id].id).toBe(id);
      expect(sourceState(id)).toBe(SOURCE_REGISTRY[id].state);
    }
  });

  it('names a brand by its brand and anything else by a message, never both', () => {
    for (const entry of ENTRIES) expect(entry.name === null).not.toBe(entry.nameKey === null);
  });
});

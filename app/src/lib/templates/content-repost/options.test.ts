import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  CLIPS_COUNT_MAX,
  CLIPS_COUNT_MIN,
  CLIPS_COUNTS,
  DEFAULT_CLIPS_COUNT,
  isClipsCount,
  PROCESSING_OPTION_ORDER,
  PROCESSING_OPTIONS,
  processingOptionState,
} from './options';

/** The media service's clips kind (`addons/media/uwu_media/kinds/clips.py`), read as written. */
const SERVICE = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/kinds/clips.py', import.meta.url)), 'utf8');

/** Whether the service reads a member of a run's input: `given.get('<name>'` is how every one of them is read. */
const serviceReads = (member: string): boolean => SERVICE.includes(`given.get('${member}'`);

const ENTRIES = PROCESSING_OPTION_ORDER.map((id) => PROCESSING_OPTIONS[id]);

describe('how many clips a run makes', () => {
  it('is the media service’s own range and its own default', () => {
    const found = /^DEFAULT_COUNT, MOST_CLIPS = (\d+), (\d+)$/m.exec(SERVICE);
    expect(found?.slice(1).map(Number)).toEqual([DEFAULT_CLIPS_COUNT, CLIPS_COUNT_MAX]);
    // the service takes a whole number from 1 up (`_count`)
    expect(SERVICE).toContain('1 <= value <= MOST_CLIPS');
    expect(CLIPS_COUNT_MIN).toBe(1);
    expect(CLIPS_COUNTS).toEqual([1, 2, 3, 4, 5]);
  });

  it('takes a whole number in the range and nothing else', () => {
    expect([1, 3, 5].every(isClipsCount)).toBe(true);
    for (const wrong of [0, 6, 2.5, -1, Number.NaN, '3', true, null, undefined]) expect(isClipsCount(wrong)).toBe(false);
  });
});

describe('the choices the setup window lists at its processing step, checked against the media service', () => {
  it('has something the engine takes and something it does not yet (so neither check below is vacuous)', () => {
    expect(ENTRIES.some((entry) => entry.state === 'built')).toBe(true);
    expect(ENTRIES.some((entry) => entry.state === 'soon')).toBe(true);
  });

  it.each(ENTRIES.filter((entry) => entry.state === 'built').map((entry) => [entry.id, entry.input]))(
    'built "%s": the service reads `%s` from a run’s input',
    (_id, input) => {
      expect(serviceReads(input)).toBe(true);
    },
  );

  it.each(ENTRIES.filter((entry) => entry.state === 'soon').map((entry) => [entry.id, entry.input]))(
    'soon "%s": the service does not read `%s` yet. If it does, flip the entry to built',
    (_id, input) => {
      expect(serviceReads(input)).toBe(false);
    },
  );

  it('lists every choice once, under its own key, and answers each with its own state', () => {
    expect([...PROCESSING_OPTION_ORDER].sort()).toEqual(Object.keys(PROCESSING_OPTIONS).sort());
    for (const id of PROCESSING_OPTION_ORDER) {
      expect(PROCESSING_OPTIONS[id].id).toBe(id);
      expect(processingOptionState(id)).toBe(PROCESSING_OPTIONS[id].state);
    }
  });
});

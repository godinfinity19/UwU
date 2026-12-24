import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  CLIPS_COUNT_MAX,
  CLIPS_COUNT_MIN,
  CLIPS_COUNTS,
  CLIPS_LENGTHS,
  DEFAULT_CLIPS_COUNT,
  DEFAULT_CLIPS_SECONDS,
  isClipsCount,
  isClipsSeconds,
  PROCESSING_OPTION_ORDER,
  PROCESSING_OPTIONS,
  processingOptionState,
  secondsToAsk,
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

describe('how long a run’s clips last at least', () => {
  const number = (pattern: RegExp): number[] => (pattern.exec(SERVICE)?.slice(1) ?? []).map(Number);

  it('stays inside what the media service takes, and its one minute is the service’s own clips of 60 to 90 seconds', () => {
    const [least, most] = number(/^LEAST_ASKED_SECONDS, MOST_ASKED_SECONDS = ([\d.]+), ([\d.]+)$/m);
    expect(CLIPS_LENGTHS.every((seconds) => seconds >= (least ?? Infinity) && seconds <= (most ?? -Infinity))).toBe(true);
    const [shortest, longest] = number(/^SHORTEST_SECONDS, LONGEST_SECONDS = ([\d.]+), ([\d.]+)$/m);
    const [share] = number(/^LONGEST_SHARE = ([\d.]+)$/m);
    expect([shortest, longest]).toEqual([DEFAULT_CLIPS_SECONDS, DEFAULT_CLIPS_SECONDS * (share ?? 0)]);
    expect(CLIPS_LENGTHS).toContain(DEFAULT_CLIPS_SECONDS);
    expect(CLIPS_LENGTHS).toContain(180);
  });

  it('takes a listed length and nothing else, and asks for none when it is the service’s own', () => {
    expect(CLIPS_LENGTHS.every(isClipsSeconds)).toBe(true);
    for (const wrong of [0, 29, 90, 241, 180.5, '180', true, null, undefined]) expect(isClipsSeconds(wrong)).toBe(false);
    expect(secondsToAsk(DEFAULT_CLIPS_SECONDS)).toBeUndefined();
    expect(secondsToAsk(180)).toBe(180);
  });
});

describe('the choices the Customise window lists for the processing, checked against the media service', () => {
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

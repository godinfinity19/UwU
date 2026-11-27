import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_STORY_COUNT,
  DEFAULT_STORY_STYLE,
  isStoryCount,
  isStoryStyle,
  RUN_FORMATS,
  STORY_COUNT_MAX,
  STORY_COUNT_MIN,
  STORY_COUNTS,
  STORY_SECONDS,
  STORY_STYLES,
} from './stories';

/** The media service's own words for stories (`addons/media/uwu_media`), read as written. */
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(`../../../../../addons/media/uwu_media/${path}`, import.meta.url)), 'utf8');
const KIND = read('kinds/clips.py');
const PICK = read('clips/pick.py');
const tuple = (words: readonly string[]): string => `(${words.map((word) => `'${word}'`).join(', ')})`;

describe('StoryX’s words, as the media service has them', () => {
  it('names the formats and the story styles the service makes, in its own order', () => {
    expect(KIND).toContain(`FORMATS = ${tuple(RUN_FORMATS)}`);
    expect(KIND).toContain(`STORY_STYLES = ${tuple(STORY_STYLES)}`);
    expect(DEFAULT_STORY_STYLE).toBe(STORY_STYLES[0]);
  });

  it('makes one to nine stories, eight unless told', () => {
    const found = /^DEFAULT_STORIES, MOST_STORIES = (\d+), (\d+)$/m.exec(KIND);
    expect(found?.slice(1).map(Number)).toEqual([DEFAULT_STORY_COUNT, STORY_COUNT_MAX]);
    expect(KIND).toContain('1 <= value <= MOST_STORIES');
    expect(STORY_COUNT_MIN).toBe(1);
    expect(STORY_COUNTS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('holds a story to thirty seconds', () => {
    expect(PICK).toMatch(new RegExp(`^STORY_SECONDS = ${STORY_SECONDS}\\.0 `, 'm'));
  });

  it('takes only a style and a count the service makes', () => {
    for (const style of STORY_STYLES) expect(isStoryStyle(style)).toBe(true);
    for (const other of ['HIGHLIGHTS', 'random', '', null, 1, ['passage'], 'constructor', '__proto__']) {
      expect(isStoryStyle(other)).toBe(false);
    }
    for (const count of STORY_COUNTS) expect(isStoryCount(count)).toBe(true);
    for (const other of [0, 10, 2.5, '8', null, Number.NaN, true]) expect(isStoryCount(other)).toBe(false);
  });
});

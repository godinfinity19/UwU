import { CLIPS_PER_RUN_MAX } from './limits';

/**
 * ── StoryX: stories made by the Long to Shorts workflow (the owner's order of 2026-11-27) ──
 *
 * A run makes stories instead of clips when it names the format: the same workflow and the same media service,
 * with the moments chosen in the style the customer picks before the run starts, and a story's length fixed.
 * Highlights are moments of their own, thirty seconds exactly; a passage is the best stretch cut into parts that
 * follow one another, for content worth following from one story to the next. Every value here is the media
 * service's own (`addons/media/uwu_media/kinds/clips.py`, `clips/pick.py`), held to it by `stories.test.ts`.
 */

/** What a run makes. A run that names no format makes clips, as every run did before stories existed. */
export const RUN_FORMATS = ['clips', 'stories'] as const;
export type RunFormat = (typeof RUN_FORMATS)[number];

/** How a run's stories are chosen, the first unless the run names the other. */
export const STORY_STYLES = ['highlights', 'passage'] as const;
export type StoryStyle = (typeof STORY_STYLES)[number];
export const DEFAULT_STORY_STYLE: StoryStyle = STORY_STYLES[0];

/** How many stories a run makes: the owner's eight unless told, a run's most at most (`limits.ts`). */
export const STORY_COUNT_MIN = 1;
export const STORY_COUNT_MAX = CLIPS_PER_RUN_MAX;
export const DEFAULT_STORY_COUNT = 8;
export const STORY_COUNTS: readonly number[] = Array.from({ length: STORY_COUNT_MAX - STORY_COUNT_MIN + 1 }, (_, i) => STORY_COUNT_MIN + i);

/** A highlight's length exactly, and the most a passage's part runs, in seconds. */
export const STORY_SECONDS = 30;

/** The platforms a stories run's clips are published on, as stories: the story channels' (`lib/publishing/channels/stories.ts`). */
export const STORY_PLATFORMS = ['facebook', 'instagram'] as const;

/**
 * The gap between two stories of a timeline unless changed (the owner's hour), the least it may be, and the days a
 * gap's list offers (ADR-141 #5, ADR-139 #1). The least is fifteen minutes: the server takes a time ten minutes ahead
 * at the soonest, and a story is up within minutes, so each is up before the next leaves and a passage's parts land
 * in their order. The story window and full automation read the same numbers.
 */
export const STORY_GAP = { defaultMinutes: 60, minMinutes: 15, daysMax: 31 } as const;

export function isStoryStyle(value: unknown): value is StoryStyle {
  return typeof value === 'string' && (STORY_STYLES as readonly string[]).includes(value);
}

export function isStoryCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= STORY_COUNT_MIN && value <= STORY_COUNT_MAX;
}

import type { BuildState } from '@/lib/engines/registry';

/**
 * ── What a clips run can be told, and what the engine takes today ───────────
 *
 * The setup window's processing step (ADR-114) lists every choice the product
 * means to offer, and offers only the ones the installed engine honours: the
 * board's own rule is "backend-supported settings only". A choice is `built`
 * when the media service reads its member from a run's input
 * (`addons/media/uwu_media/kinds/clips.py`), and `soon` until it does;
 * `options.test.ts` reads that file and fails when an entry and the service
 * disagree, so a choice cannot be offered that a run would silently ignore.
 *
 * Client-safe: no zod, no server import.
 */

/** How many clips a run makes: the media service's own range and default (`DEFAULT_COUNT`, `MOST_CLIPS`, `_count`). */
export const CLIPS_COUNT_MIN = 1;
export const CLIPS_COUNT_MAX = 5;
export const DEFAULT_CLIPS_COUNT = 3;

/** Every count a run takes, in order: what the window draws its choices from. */
export const CLIPS_COUNTS: readonly number[] = Array.from({ length: CLIPS_COUNT_MAX - CLIPS_COUNT_MIN + 1 }, (_, i) => CLIPS_COUNT_MIN + i);

export function isClipsCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= CLIPS_COUNT_MIN && value <= CLIPS_COUNT_MAX;
}

export const PROCESSING_OPTION_ORDER = ['picture', 'count', 'shape', 'captions', 'length', 'frame'] as const;
export type ProcessingOptionId = (typeof PROCESSING_OPTION_ORDER)[number];

export type ProcessingOption = {
  readonly id: ProcessingOptionId;
  readonly state: BuildState;
  /** the member of a run's input the media service reads for it, or will */
  readonly input: string;
};

export const PROCESSING_OPTIONS = {
  // which picture the run fetches: the sharpest, or a smaller one for a shorter wait (`quality.ts`)
  picture: { id: 'picture', state: 'built', input: 'quality' },
  count: { id: 'count', state: 'built', input: 'count' },
  // the clip's shape: vertical is what a run makes today; square and wide wait for the engine
  shape: { id: 'shape', state: 'soon', input: 'shape' },
  // captions are always written today; a clip without them waits for the engine
  captions: { id: 'captions', state: 'soon', input: 'captions' },
  // a clip runs 60 to 90 seconds today; a shorter or a longer one waits for the engine
  length: { id: 'length', state: 'soon', input: 'length' },
  // the frame follows the speaker today; the second frame is the spec's T10
  frame: { id: 'frame', state: 'soon', input: 'frame' },
} as const satisfies Record<ProcessingOptionId, ProcessingOption>;

export function processingOptionState(id: ProcessingOptionId): BuildState {
  return PROCESSING_OPTIONS[id].state;
}

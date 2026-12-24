import { DEFAULT_CLIPS_COUNT, DEFAULT_CLIPS_SECONDS, isClipsCount, isClipsSeconds } from '@/lib/templates/content-repost/options';
import { DEFAULT_CLIPS_QUALITY, isClipsQuality, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import {
  DEFAULT_STORY_COUNT,
  DEFAULT_STORY_STYLE,
  isStoryCount,
  isStoryStyle,
  STORY_PLATFORMS,
  type RunFormat,
  type StoryStyle,
} from '@/lib/templates/content-repost/stories';
import type { WorkflowRun } from '@/lib/workspace/types';

/**
 * ── How a run is made and where it is meant to go, as a model (ADR-114 #7 to #9) ──
 *
 * The draft the Customise window shows and changes (`customise-model.ts` keeps it), how a kept one is read back, the
 * rules that differ between clips and stories, and the queue a started run waits in.
 *
 * What comes back from the browser's storage is checked member by member.
 *
 * Pure and free of zod, so a page can import it.
 */

export type SetupDraft = {
  /** what the run makes: clips, or stories (StoryX, ADR-141) */
  readonly format: RunFormat;
  /** how a stories run chooses its stories; a clips run sends none */
  readonly style: StoryStyle;
  readonly quality: ClipsQuality;
  /** how many clips, or stories, the run makes: its format's own range */
  readonly count: number;
  /** how long a clips run's clips last at least, in seconds (`CLIPS_LENGTHS`); a stories run's are its style's own */
  readonly seconds: number;
  /** the publishing accounts the clips are meant for, by id */
  readonly destinations: readonly string[];
};

export const EMPTY_DRAFT: SetupDraft = {
  format: 'clips',
  style: DEFAULT_STORY_STYLE,
  quality: DEFAULT_CLIPS_QUALITY,
  count: DEFAULT_CLIPS_COUNT,
  seconds: DEFAULT_CLIPS_SECONDS,
  destinations: [],
};

const fitsCount = (format: RunFormat, count: unknown): count is number => (format === 'stories' ? isStoryCount(count) : isClipsCount(count));
const defaultCount = (format: RunFormat): number => (format === 'stories' ? DEFAULT_STORY_COUNT : DEFAULT_CLIPS_COUNT);

/**
 * A draft opened for one format: a count kept for the other format, or one this format does not take, is this
 * format's default (eight stories, three clips).
 */
export function openedAs(format: RunFormat, draft: SetupDraft): SetupDraft {
  return { ...draft, format, count: draft.format === format && fitsCount(format, draft.count) ? draft.count : defaultCount(format) };
}

/** Whether an account on this platform may take the run's clips: any for clips, a story platform's for stories. */
export function takesFormat(format: RunFormat, platform: string | undefined): boolean {
  return format === 'clips' || (platform !== undefined && (STORY_PLATFORMS as readonly string[]).includes(platform));
}

/**
 * A draft read back, or null for what is not one. Nothing is trusted: a choice it does not know is the default, and a
 * destination that is not one of the organization's accounts today is dropped.
 */
export function readDraft(stored: string | null, knownAccounts: ReadonlySet<string>): SetupDraft | null {
  if (!stored) return null;
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const style: unknown = Reflect.get(value, 'style');
  const quality: unknown = Reflect.get(value, 'quality');
  const count: unknown = Reflect.get(value, 'count');
  const seconds: unknown = Reflect.get(value, 'seconds');
  const destinations: unknown = Reflect.get(value, 'destinations');
  const format: RunFormat = Reflect.get(value, 'format') === 'stories' ? 'stories' : 'clips';
  return {
    format,
    style: isStoryStyle(style) ? style : DEFAULT_STORY_STYLE,
    quality: isClipsQuality(quality) ? quality : DEFAULT_CLIPS_QUALITY,
    count: fitsCount(format, count) ? count : defaultCount(format),
    seconds: isClipsSeconds(seconds) ? seconds : DEFAULT_CLIPS_SECONDS,
    destinations: Array.isArray(destinations) ? destinations.filter((id): id is string => typeof id === 'string' && knownAccounts.has(id)) : [],
  };
}

/* ── the queue ─────────────────────────────────────────────────────────────── */

const startOf = (run: WorkflowRun): number => Date.parse(run.startedAt ?? run.syncedAt) || 0;
const isWorking = (run: WorkflowRun): boolean => run.status === 'queued' || run.status === 'running';

/**
 * The workflow's runs that wait or work ahead of one run, oldest first: the ones started before it. A run the
 * list does not hold yet was started a moment ago, so every run that waits or works is ahead of it.
 */
export function queueAhead(runs: readonly WorkflowRun[], runId: string): WorkflowRun[] {
  const mine = runs.find((run) => run.id === runId);
  return runs
    .filter((run) => run.id !== runId && isWorking(run) && (mine === undefined || startOf(run) < startOf(mine)))
    .sort((a, b) => startOf(a) - startOf(b));
}

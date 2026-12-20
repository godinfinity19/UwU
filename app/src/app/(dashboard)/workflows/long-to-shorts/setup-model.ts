import { MAX_LINK_LENGTH, youtubeVideoId } from '@/lib/templates/content-repost/link';
import { DEFAULT_CLIPS_COUNT, DEFAULT_CLIPS_SECONDS, isClipsCount, isClipsSeconds, secondsToAsk } from '@/lib/templates/content-repost/options';
import { DEFAULT_CLIPS_QUALITY, isClipsQuality, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import { YOUTUBE_TAKES } from '@/lib/templates/content-repost/sources';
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

import type { StartRequest } from '../clips-model';

/**
 * ── The setup window, as a model (ADR-114 #5 to #9) ─────────────────────────
 *
 * The board's five steps and what the person has chosen so far (the draft):
 * which step may be left, which the rail may reach, how each stands beside the
 * open one, and what a start sends. A run starts only when no step is blocked;
 * today that is the source alone, which wants a video's link and the channel it
 * is on, whose owner's file the run takes (ADR-173); on the link path
 * (`YOUTUBE_TAKES`), the person's word that the video is theirs to reuse.
 *
 * The draft is kept for the tab while the person signs in at a platform and
 * comes back (`writeDraft`, `readDraft`): it holds a link and choices, never a
 * secret, and what comes back is checked member by member.
 *
 * Pure and free of zod, so the window can import it.
 */

export const SETUP_STEPS = ['mode', 'source', 'processing', 'publishing', 'review'] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number];

/** Where the window opens: asking for one video chose the mode already. */
export const FIRST_STEP: SetupStepId = 'source';

export type SetupDraft = {
  readonly link: string;
  /** the organization's YouTube account the video is on, by id; '' for none chosen (ADR-173) */
  readonly channel: string;
  /** the person's word that the video is theirs to reuse, on the link path only; given again for each start */
  readonly rights: boolean;
  /** what the run makes: clips, or stories (StoryX, ADR-141), as the tab the window was opened from */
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
  link: '',
  channel: '',
  rights: false,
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
 * A draft opened for the tab the window was opened from: a count kept for the other format, or one this format
 * does not take, is this format's default (eight stories, three clips).
 */
export function openedAs(format: RunFormat, draft: SetupDraft): SetupDraft {
  return { ...draft, format, count: draft.format === format && fitsCount(format, draft.count) ? draft.count : defaultCount(format) };
}

/** Whether an account on this platform may take the run's clips: any for clips, a story platform's for stories. */
export function takesFormat(format: RunFormat, platform: string | undefined): boolean {
  return format === 'clips' || (platform !== undefined && (STORY_PLATFORMS as readonly string[]).includes(platform));
}

/**
 * What holds the person at a step: the link is not a video's, no channel is chosen for it, or, on the link path,
 * they have not said the video is theirs.
 */
export type StepProblem = 'link' | 'channel' | 'rights';

const indexOf = (step: SetupStepId): number => SETUP_STEPS.indexOf(step);

export function stepAfter(step: SetupStepId): SetupStepId | null {
  return SETUP_STEPS[indexOf(step) + 1] ?? null;
}

export function stepBefore(step: SetupStepId): SetupStepId | null {
  return SETUP_STEPS[indexOf(step) - 1] ?? null;
}

/** What stops a step from being left, or null. Only the source can: every other choice has a default. */
export function stepProblem(step: SetupStepId, draft: SetupDraft): StepProblem | null {
  if (step !== 'source') return null;
  if (youtubeVideoId(draft.link) === null) return 'link';
  if (YOUTUBE_TAKES === 'link') return draft.rights ? null : 'rights';
  return draft.channel === '' ? 'channel' : null;
}

/** The first step that stops a start, or null when a run may start. */
export function blockedStep(draft: SetupDraft): SetupStepId | null {
  return SETUP_STEPS.find((step) => stepProblem(step, draft) !== null) ?? null;
}

/** Whether the rail may open a step: any step up to the blocked one, and every step once none is. */
export function canVisit(target: SetupStepId, draft: SetupDraft): boolean {
  const blocked = blockedStep(draft);
  return blocked === null || indexOf(target) <= indexOf(blocked);
}

/** How a step stands beside the open one: the open one, one behind it with nothing left to do, or one still to do. */
export type StepStanding = 'done' | 'current' | 'todo';

export function standingOf(step: SetupStepId, current: SetupStepId, draft: SetupDraft): StepStanding {
  if (step === current) return 'current';
  // a step with a problem is never done, wherever the person is: they came back and emptied the link
  if (stepProblem(step, draft) !== null) return 'todo';
  return indexOf(step) < indexOf(current) ? 'done' : 'todo';
}

/**
 * What a start sends, from a draft nothing holds back: the link as pasted, the choices, each destination once, and
 * the channel YouTube is asked about (or, on the link path, the person's word); a stories run its format and style
 * too, a clips run neither, but its clips' length when it is not the service's own.
 */
export function startRequestOf(draft: SetupDraft): StartRequest | null {
  if (blockedStep(draft) !== null) return null;
  const chosen = { link: draft.link, quality: draft.quality, count: draft.count, destinations: [...new Set(draft.destinations)] };
  const request: StartRequest = YOUTUBE_TAKES === 'link' ? { ...chosen, rights: true } : { ...chosen, channel: draft.channel };
  if (draft.format === 'stories') return { ...request, format: 'stories', style: draft.style };
  const seconds = secondsToAsk(draft.seconds);
  return seconds === undefined ? request : { ...request, seconds };
}

/* ── the draft, kept for the tab ───────────────────────────────────────────── */

/** The draft as text. The person's word on the video is not written: it is given again for each start. */
export function writeDraft(draft: SetupDraft): string {
  return JSON.stringify({
    link: draft.link,
    channel: draft.channel,
    format: draft.format,
    style: draft.style,
    quality: draft.quality,
    count: draft.count,
    seconds: draft.seconds,
    destinations: draft.destinations,
  });
}

/**
 * A draft read back, or null for what is not one. Nothing is trusted: a link longer than a run takes is no
 * link, a choice it does not know is the default, and a destination or a channel that is not one of the
 * organization's accounts today is dropped.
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
  const link: unknown = Reflect.get(value, 'link');
  const channel: unknown = Reflect.get(value, 'channel');
  const style: unknown = Reflect.get(value, 'style');
  const quality: unknown = Reflect.get(value, 'quality');
  const count: unknown = Reflect.get(value, 'count');
  const seconds: unknown = Reflect.get(value, 'seconds');
  const destinations: unknown = Reflect.get(value, 'destinations');
  const format: RunFormat = Reflect.get(value, 'format') === 'stories' ? 'stories' : 'clips';
  return {
    link: typeof link === 'string' && Array.from(link).length <= MAX_LINK_LENGTH ? link : '',
    channel: typeof channel === 'string' && knownAccounts.has(channel) ? channel : '',
    rights: false,
    format,
    style: isStoryStyle(style) ? style : DEFAULT_STORY_STYLE,
    quality: isClipsQuality(quality) ? quality : DEFAULT_CLIPS_QUALITY,
    count: fitsCount(format, count) ? count : defaultCount(format),
    seconds: isClipsSeconds(seconds) ? seconds : DEFAULT_CLIPS_SECONDS,
    destinations: Array.isArray(destinations) ? destinations.filter((id): id is string => typeof id === 'string' && knownAccounts.has(id)) : [],
  };
}

/**
 * The accounts ticked when the window opens: the ones kept from before that can still be published to, or
 * every connected account for a person who has not chosen yet. An account that needs a new sign-in is never
 * ticked: a clip could not be sent to it; nor, for stories, one whose platform publishes none.
 */
export function openingDestinations(
  stored: string | null,
  accounts: readonly { readonly id: string; readonly status: string; readonly platform?: string }[],
  format: RunFormat = 'clips',
): string[] {
  const connected = accounts.filter((account) => account.status === 'connected' && takesFormat(format, account.platform)).map((account) => account.id);
  const kept = readDraft(stored, new Set(connected));
  return kept ? [...kept.destinations] : connected;
}

/**
 * The channel chosen when the window opens (ADR-173): the one kept from before while it is still connected, or the
 * organization's only connected YouTube channel; none where the person has to choose, or has none to choose.
 */
export function openingChannel(stored: string | null, accounts: readonly { readonly id: string; readonly status: string; readonly platform?: string }[]): string {
  const channels = accounts.filter((account) => account.status === 'connected' && account.platform === 'youtube').map((account) => account.id);
  const kept = readDraft(stored, new Set(channels))?.channel ?? '';
  if (kept !== '') return kept;
  return channels.length === 1 ? (channels[0] ?? '') : '';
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

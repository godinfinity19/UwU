import { z } from 'zod';

import { CLIPS_COUNT_MAX, CLIPS_COUNT_MIN, CLIPS_LENGTHS } from './options';
import { CLIPS_QUALITIES, type ClipsQuality } from './quality';
import { RUN_FORMATS, STORY_COUNT_MAX, STORY_STYLES, type RunFormat, type StoryStyle } from './stories';

/**
 * ── What a clips run was asked to do, kept with the run (ADR-114 #10) ───────
 *
 * `workflow_runs.request` (migration `0021`): the video by its public id, its
 * title and channel as the platform's public listing gave them, the choices
 * made in the setup window, and the publishing accounts its clips are meant
 * for. The library names a video by it, and a clip's publish window ticks
 * those accounts. Nothing of the video's content is kept, and never the link
 * as it was pasted: a share link can carry a tracker.
 *
 * Written by `startClips` from checked values and read back through the
 * schema, so a stored value of any other shape is no request, never a failed
 * page.
 *
 * A stories run (StoryX, `stories.ts`) also keeps its format and its style; a
 * request with no format is a clips run, as every one kept before stories
 * existed, and the count's ceiling is the format's own.
 */

export const RUN_REQUEST_VERSION = 1;
/** The most accounts a run's clips are meant for: an organization's Pages and the accounts hanging from them. */
export const MAX_REQUEST_DESTINATIONS = 20;
const MAX_TITLE_CHARS = 200;
const MAX_CHANNEL_CHARS = 100;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export const runRequestSchema = z.object({
  v: z.literal(RUN_REQUEST_VERSION),
  source: z.literal('youtube'),
  videoId: z.string().regex(VIDEO_ID),
  // twice the characters `cut` keeps: zod counts UTF-16 units, and a character outside the basic plane is two of them
  title: z.string().max(MAX_TITLE_CHARS * 2).nullable(),
  channel: z.string().max(MAX_CHANNEL_CHARS * 2).nullable(),
  quality: z.enum(CLIPS_QUALITIES),
  format: z.enum(RUN_FORMATS).optional(),
  style: z.enum(STORY_STYLES).optional(),
  count: z.number().int().min(CLIPS_COUNT_MIN).max(STORY_COUNT_MAX),
  // how long a clips run's clips were asked to last at least (`options.ts`); none for the service's own clips
  seconds: z.number().int().min(Math.min(...CLIPS_LENGTHS)).max(Math.max(...CLIPS_LENGTHS)).optional(),
  destinations: z.array(z.guid()).max(MAX_REQUEST_DESTINATIONS),
}).superRefine((request, ctx) => {
  const stories = request.format === 'stories';
  if (request.count > (stories ? STORY_COUNT_MAX : CLIPS_COUNT_MAX)) ctx.addIssue({ code: 'custom', path: ['count'], message: 'count' });
  // a style says how stories are chosen: a stories run names one, a clips run none
  if (stories !== (request.style !== undefined)) ctx.addIssue({ code: 'custom', path: ['style'], message: 'style' });
  // a story's length is its style's own: a stories run is never told one
  if (stories && request.seconds !== undefined) ctx.addIssue({ code: 'custom', path: ['seconds'], message: 'seconds' });
});
export type RunRequest = z.infer<typeof runRequestSchema>;

/** What a run was asked to make: a request with no format is a clips run. */
export function formatOf(request: RunRequest): RunFormat {
  return request.format ?? 'clips';
}

/** A stored request, or null for a run that kept none and for anything that is not one. */
export function readRunRequest(stored: unknown): RunRequest | null {
  const read = runRequestSchema.safeParse(stored);
  return read.success ? read.data : null;
}

/** The first `max` characters of a text, counted as characters are read, never in half of one. */
function cut(text: string, max: number): string {
  const characters = Array.from(text);
  return characters.length <= max ? text : characters.slice(0, max).join('');
}

/**
 * A request from what the start checked: a video's id, what its listing said of it (or nothing), and the
 * choices. A clips request names no format, so it reads as every request kept before stories existed.
 */
export function buildRunRequest(input: {
  readonly videoId: string;
  readonly facts: { readonly title: string; readonly channel: string | null } | null;
  readonly quality: ClipsQuality;
  readonly count: number;
  readonly destinations: readonly string[];
  readonly format?: RunFormat;
  readonly style?: StoryStyle;
  readonly seconds?: number;
}): RunRequest {
  const stories = input.format === 'stories';
  return {
    v: RUN_REQUEST_VERSION,
    source: 'youtube',
    videoId: input.videoId,
    title: input.facts ? cut(input.facts.title, MAX_TITLE_CHARS) : null,
    channel: input.facts?.channel ? cut(input.facts.channel, MAX_CHANNEL_CHARS) : null,
    quality: input.quality,
    ...(stories ? { format: 'stories' as const, style: input.style } : {}),
    count: input.count,
    ...(!stories && input.seconds !== undefined ? { seconds: input.seconds } : {}),
    destinations: [...input.destinations],
  };
}

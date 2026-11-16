import { z } from 'zod';

import { CLIPS_COUNT_MAX, CLIPS_COUNT_MIN } from './options';
import { CLIPS_QUALITIES, type ClipsQuality } from './quality';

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
  count: z.number().int().min(CLIPS_COUNT_MIN).max(CLIPS_COUNT_MAX),
  destinations: z.array(z.guid()).max(MAX_REQUEST_DESTINATIONS),
});
export type RunRequest = z.infer<typeof runRequestSchema>;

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

/** A request from what the start checked: a video's id, what its listing said of it (or nothing), and the choices. */
export function buildRunRequest(input: {
  readonly videoId: string;
  readonly facts: { readonly title: string; readonly channel: string | null } | null;
  readonly quality: ClipsQuality;
  readonly count: number;
  readonly destinations: readonly string[];
}): RunRequest {
  return {
    v: RUN_REQUEST_VERSION,
    source: 'youtube',
    videoId: input.videoId,
    title: input.facts ? cut(input.facts.title, MAX_TITLE_CHARS) : null,
    channel: input.facts?.channel ? cut(input.facts.channel, MAX_CHANNEL_CHARS) : null,
    quality: input.quality,
    count: input.count,
    destinations: [...input.destinations],
  };
}

import { z } from 'zod';

import type { HookPlace } from '@/lib/editor/story-hook';

import { formatOf, type RunRequest } from './request';
import { DEFAULT_STORY_STYLE, type StoryStyle } from './stories';

/**
 * ── A run's hook lines, as the control plane keeps them (ADR-141 #3, ADR-152) ──
 *
 * The burn is a run of its own on the customer's server (`addons/media/uwu_media/kinds/hooks.py`), started
 * through the same door as the clips or stories it burns and kept as a `workflow_runs` row whose request says which
 * run it burns (`hooksOf`) and how many of its lines the writer wrote. Never the lines themselves: the writer's words
 * are kept only as a publication's (ADR-138), and a hook's live in its pictures alone.
 *
 * Read back through the schema, so a request of any other shape is no hooks request: a clips run's request is
 * never one (it has no `hooksOf`), and a hooks request is never a clips run's (`request.ts`: it has no video).
 */

export const HOOKS_REQUEST_VERSION = 1;
/** The most clips one run makes: nine stories, five clips. */
const MOST_STORIES = 9;

/** What a burn's run made: clips, or stories in a style. Where each clip stands follows from it (`placeOf`). */
export type HookSource = 'clips' | StoryStyle;

/** What a run was asked to make, as its hooks read it: clips, or stories in the style its request names. */
export function hookSourceOf(asked: RunRequest): HookSource {
  return formatOf(asked) === 'stories' ? (asked.style ?? DEFAULT_STORY_STYLE) : 'clips';
}

const hooksRequestSchema = z.object({
  v: z.literal(HOOKS_REQUEST_VERSION),
  hooksOf: z.guid(),
  written: z.number().int().min(0).max(MOST_STORIES),
  plain: z.number().int().min(0).max(MOST_STORIES),
});
export type HooksRequest = z.infer<typeof hooksRequestSchema>;

/** The request a burn is kept with: the run it burns, and how many of its lines the writer wrote. */
export function buildHooksRequest(hooksOf: string, lines: readonly { readonly written: boolean }[]): HooksRequest {
  const written = lines.filter((line) => line.written).length;
  return { v: HOOKS_REQUEST_VERSION, hooksOf, written, plain: lines.length - written };
}

/** A stored request read as a hooks run's, or null for anything else. */
export function readHooksRequest(stored: unknown): HooksRequest | null {
  const read = hooksRequestSchema.safeParse(stored);
  return read.success ? read.data : null;
}

/** The burns of one run among rows read: the newest, and the newest whose clips are there to be shown. */
export type Burns<R> = { readonly latest: R | null; readonly done: R | null };

/** The rows that burn `runId`, newest first by when each started: a failed burn after a good one leaves its clips shown. */
export function burnsOf<R extends { readonly status: string; readonly started_at: string | null; readonly request?: unknown }>(
  rows: readonly R[],
  runId: string,
): Burns<R> {
  const own = rows
    .filter((row) => readHooksRequest(row.request)?.hooksOf === runId)
    .sort((a, b) => (Date.parse(b.started_at ?? '') || 0) - (Date.parse(a.started_at ?? '') || 0));
  return { latest: own[0] ?? null, done: own.find((row) => row.status === 'succeeded') ?? null };
}

/**
 * Where a clip stands among what its run made: a clip of a clips run, a moment of its own; a story, a part of its
 * passage, counted against the last part the run made (a part dropped in the middle leaves the parts after it parts
 * still), or a highlight of its own.
 */
export function placeOf(source: HookSource, n: number, made: readonly number[]): HookPlace {
  if (source === 'clips') return { kind: 'clip' };
  if (source === 'highlights') return { kind: 'highlight' };
  return { kind: 'part', n, of: Math.max(n, ...made) };
}

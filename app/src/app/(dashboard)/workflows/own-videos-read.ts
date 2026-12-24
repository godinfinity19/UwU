import type { ActionResult, Failure, Found } from '@/lib/action-result';
import { askOverHttp } from '@/lib/net/ask-over-http';
import { within } from '@/lib/net/within';
import type { FindAnswer, FindCursor, FileFacts, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';

import { CHANNEL_READ_LIMIT_MS } from './channel-read';

/**
 * ── The workspace's own videos, looked through a page at a time (ADR-169) ───
 *
 * The search for the video a file is (`findOwnVideo`) and the archive way's walk of the connected channels
 * (`walkChannels`). Each step may wait on YouTube as long as a page of a channel's list does, and goes over HTTP beside
 * the page's actions. A step that got no answer throws: the search and the walk each say so in words of their own, and
 * tell us once. Nothing is cut off, since the server may be keeping what YouTube has just said.
 */
const step = <T>(fetcher: typeof fetch, name: 'find' | 'walk', asked: object, isValue: (value: unknown) => value is T): Promise<Found<T> | Failure> =>
  within(CHANNEL_READ_LIMIT_MS, () => askOverHttp(fetcher, `/api/channel-videos/${name}`, { method: 'POST', body: new Blob([JSON.stringify(asked)], { type: 'application/json' }) }, isValue));

/** The search's steps, asked through `fetcher`. */
export const findOverHttp =
  (fetcher: typeof fetch) =>
  (file: FileFacts, cursor: FindCursor): Promise<ActionResult<FindAnswer>> =>
    step(fetcher, 'find', { file, cursor }, isFindAnswer);

/** The walk's steps, asked through `fetcher`. */
export const walkOverHttp =
  (fetcher: typeof fetch) =>
  (cursor: WalkCursor | null): Promise<ActionResult<WalkAnswer>> =>
    step(fetcher, 'walk', { cursor }, isWalkAnswer);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** What each state of a search must carry for the page to go on from it. */
const CARRIES: ReadonlyMap<unknown, (answer: Record<string, unknown>) => boolean> = new Map([
  ['found', (answer) => isObject(answer.video)],
  ['more', (answer) => isObject(answer.cursor)],
  ['refused', (answer) => typeof answer.why === 'string'],
]);

const isFindAnswer = (value: unknown): value is FindAnswer => isObject(value) && CARRIES.get(value.state)?.(value) === true;
const isWalkAnswer = (value: unknown): value is WalkAnswer => isObject(value) && Array.isArray(value.videos) && (value.cursor === null || isObject(value.cursor));

import type { ActionResult, Failure, Found } from '@/lib/action-result';
import { askOverHttp } from '@/lib/net/ask-over-http';
import { within } from '@/lib/net/within';
import type { FileFacts, FindAnswer, FindCursor, LinkAnswer, StartVideo, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';

import { CHANNEL_READ_LIMIT_MS } from './channel-read';

/**
 * ── The workspace's own videos, asked about beside the page's actions (ADR-169) ───
 *
 * The search for the video a file is (`findOwnVideo`) and the archive way's walk of the connected channels
 * (`walkChannels`), a page at a time; whose video a link names (`readVideoLink`); and whether a file is the video
 * chosen first (`checkOwnFile`). Each may wait on YouTube as long as a page of a channel's list does, so it goes over
 * HTTP. One that got no answer throws: its caller says so in words of its own, and tells us once. Nothing is cut off,
 * since the server may be keeping what YouTube has just said.
 */
const step = <T>(fetcher: typeof fetch, name: 'find' | 'walk' | 'link' | 'check', asked: object, isValue: (value: unknown) => value is T): Promise<Found<T> | Failure> =>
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

/** A video as a check names it: by its id and the account it is said to be on, whatever else is known of it. */
export type NamedOnChannel = Pick<Extract<StartVideo, { from: 'file' }>, 'videoId' | 'accountId'>;

/** Whose video a link names, asked through `fetcher`; `fromGoogle` when the page offers its person the file from Google. */
export const linkOverHttp =
  (fetcher: typeof fetch) =>
  (link: string, fromGoogle: boolean): Promise<ActionResult<LinkAnswer>> =>
    step(fetcher, 'link', { link, fromGoogle }, isLinkAnswer);

/** Whether a file is the one video named, asked through `fetcher`. */
export const checkOverHttp =
  (fetcher: typeof fetch) =>
  ({ videoId, accountId }: NamedOnChannel, file: FileFacts): Promise<ActionResult<{ title: string }>> =>
    step(fetcher, 'check', { video: { videoId, accountId }, file }, isTitled);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** What each state of a search must carry for the page to go on from it. */
const CARRIES: ReadonlyMap<unknown, (answer: Record<string, unknown>) => boolean> = new Map([
  ['found', (answer) => isObject(answer.video)],
  ['more', (answer) => isObject(answer.cursor)],
  ['refused', (answer) => typeof answer.why === 'string'],
]);

const isFindAnswer = (value: unknown): value is FindAnswer => isObject(value) && CARRIES.get(value.state)?.(value) === true;
const isWalkAnswer = (value: unknown): value is WalkAnswer => isObject(value) && Array.isArray(value.videos) && (value.cursor === null || isObject(value.cursor));
const isLinkAnswer = (value: unknown): value is LinkAnswer => isObject(value) && (value.state === 'yours' ? isObject(value.video) : value.state === 'refused' && typeof value.why === 'string');
const isTitled = (value: unknown): value is { title: string } => isObject(value) && typeof value.title === 'string';

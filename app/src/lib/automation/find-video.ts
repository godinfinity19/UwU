import 'server-only';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import { listSource, openSource, type SourceList, type SourceVideo } from '@/lib/automation/sources';
import { reportServerTrouble } from '@/lib/observability/server';
import { listAccounts, reachAccount } from '@/lib/publishing/accounts';
import { platformErrorKey, platformLogLine } from '@/lib/publishing/platform-error';
import type { ChannelVideo, FileFacts, FindAnswer, FindCursor, FoundVideo, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';
import { judgePage, matchKind, type PageVerdict } from '@/lib/youtube/match';
import { readVideoFacts, type VideoFile } from '@/lib/youtube/uploads';

/**
 * ── Searching the connected channels for a file ─────────────────────────────
 *
 * One call judges one page of one channel's kept list (`listSource`) and answers with the video, a refusal, or the
 * cursor to ask again with, so a long channel is walked a request at a time. The channels are the connected YouTube
 * accounts in the order of their ids. A newly listed video's file is measured with its facts; a kept one that may be
 * as long as the file is measured here, in one call, and compared by the title YouTube gives in that answer: a video is
 * often renamed after it was kept. A size or a length of a file is held for this request only.
 * The cursor says where to go on and nothing more: it comes back from the page, and a start decides again.
 * An archive of many files walks the same pages once (`walkVideos`) and is judged on the person's own computer.
 */

/** How far a kept length (whole seconds) may be from the file's for the video's file to be asked about. */
const NEAR_MS = 2000;
/**
 * How old a list's first page may be when a search opens it. The file in hand is often of the newest upload, and a
 * person told that only published videos are searched publishes it and tries again: six hours would refuse them until
 * then. One unit a search, and one page a minute at most.
 */
const NEWEST_EVERY_MS = 60_000;

const START: FindCursor = { channel: 0, after: null, studio: [], length: false };

/** One step of a search for `file` among the organisation's channels, from `cursor` (null to begin). */
export async function findVideo(orgId: string, file: FileFacts, cursor: FindCursor | null, nowMs: number): Promise<FindAnswer | Failure> {
  const from = cursor ?? START;
  const channels = await youtubeChannels(orgId);
  if (isFailure(channels)) return channels;
  if (channels.length === 0) return fail('clips.err.connectChannel');

  const accountId = channels[from.channel];
  // the cursor is past the last channel (one left since): what was carried decides
  if (accountId === undefined) return answerOf(judgePage<FoundVideo>([], from, true), from);

  const files = new Map<string, VideoFile>();
  const list = await channelPage(orgId, accountId, from.after, nowMs, files);
  if (list === 'busy') return { state: 'more', cursor: from, busy: true };
  if (list === 'nothing') return { state: 'more', cursor: from };
  if (isFailure(list)) return list;

  const near = list.videos.filter((video) => video.eligibility !== 'gone' && mayBeAsLong(video.seconds, file.durationMs));
  const titles = await measureRest(orgId, accountId, near, files);
  if (isFailure(titles)) return titles;
  const page = near.flatMap((video) => judged(file, accountId, { ...video, title: titles.get(video.videoId) || video.title }, files.get(video.videoId)));

  const pageMore = list.more && list.cursor !== null;
  const verdict = judgePage(page, from, !pageMore && from.channel === channels.length - 1);
  return answerOf(verdict, pageMore ? { channel: from.channel, after: list.cursor } : { channel: from.channel + 1, after: null });
}

/** One step of a walk of every connected channel's videos with what their files measure, from `cursor`. */
export async function walkVideos(orgId: string, cursor: WalkCursor | null, nowMs: number): Promise<WalkAnswer | Failure> {
  const from = cursor ?? { channel: 0, after: null };
  const channels = await youtubeChannels(orgId);
  if (isFailure(channels)) return channels;
  if (channels.length === 0) return fail('clips.err.connectChannel');

  const accountId = channels[from.channel];
  if (accountId === undefined) return { videos: [], cursor: null };
  const files = new Map<string, VideoFile>();
  const list = await channelPage(orgId, accountId, from.after, nowMs, files);
  if (list === 'busy') return { videos: [], cursor: from, busy: true };
  if (list === 'nothing') return { videos: [], cursor: from };
  if (isFailure(list)) return list;

  const present = list.videos.filter((video) => video.eligibility !== 'gone');
  const titles = await measureRest(orgId, accountId, present, files);
  if (isFailure(titles)) return titles;
  const videos = present.flatMap((video) => measured(accountId, { ...video, title: titles.get(video.videoId) || video.title }, files.get(video.videoId)));
  if (list.more && list.cursor !== null) return { videos, cursor: { channel: from.channel, after: list.cursor } };
  return { videos, cursor: from.channel < channels.length - 1 ? { channel: from.channel + 1, after: null } : null };
}

/**
 * A page of a channel's kept list, with what its newly listed videos' files measure put in `files`. `busy`: another
 * request is reading it, and judged now it could miss the newest upload. `nothing`: a page was read and brought
 * nothing past the cursor.
 */
async function channelPage(orgId: string, accountId: string, after: string | null, nowMs: number, files: Map<string, VideoFile>): Promise<SourceList | 'busy' | 'nothing' | Failure> {
  const source = await openSource(orgId, accountId);
  if (isFailure(source)) return source;
  const list = await listSource(orgId, source.sourceId, after, nowMs, { files, firstPageEveryMs: NEWEST_EVERY_MS });
  if (isFailure(list)) return list;
  if (list.busy && (after === null || list.videos.length === 0)) return 'busy';
  return list.videos.length === 0 && list.more ? 'nothing' : list;
}

/** The connected YouTube accounts, in one order every request of a search shares. */
async function youtubeChannels(orgId: string): Promise<readonly string[] | Failure> {
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  return accounts
    .filter((account) => account.platform === 'youtube' && account.status === 'connected')
    .map((account) => account.id)
    .sort();
}

/**
 * Whether a kept video's length leaves it able to be the file: unknown on either side, it may be. A kept length is
 * unknown when it is null or 0 (YouTube's `P0D` while a video is processing or live, which no later read replaces).
 */
const mayBeAsLong = (seconds: number | null, durationMs: number | null): boolean =>
  durationMs === null || !seconds || Math.abs(seconds * 1000 - durationMs) <= NEAR_MS;

/**
 * Add to `files` what the videos not measured yet measure, asked in one call; with none left, YouTube is not asked. The
 * title each has now, by its id: the one kept may be 25 days old.
 */
async function measureRest(orgId: string, accountId: string, videos: readonly SourceVideo[], files: Map<string, VideoFile>): Promise<ReadonlyMap<string, string> | Failure> {
  const ids = videos.map((video) => video.videoId).filter((id) => !files.has(id));
  if (ids.length === 0) return new Map();
  const account = await reachAccount(orgId, accountId);
  if (isFailure(account)) return account;
  const described = await readVideoFacts(account.token, ids, { files: true });
  if (!described.ok) {
    reportServerTrouble('automation.source', `[find] YouTube refused reading what videos' files measure: ${platformLogLine(described.error)}`, 'warning', { kind: described.error.kind });
    return fail(platformErrorKey(described.error));
  }
  for (const video of described.value) files.set(video.videoId, video.file);
  return new Map(described.value.map((video) => [video.videoId, video.title]));
}

/** A video with what its file measures; nothing for one YouTube was asked about and no longer describes. */
function measured(accountId: string, video: SourceVideo, file: VideoFile | undefined): ChannelVideo[] {
  if (!file) return [];
  // the file's own length first, then the listed one, as `judgeOwnership` takes them
  const durationMs = file.durationMs ?? (video.seconds ? video.seconds * 1000 : null);
  const picture = `/api/channel-videos/${video.id}/picture`;
  return [{ videoId: video.videoId, accountId, title: video.title, picture, sizeBytes: file.sizeBytes, durationMs, runId: video.runId }];
}

/** A video with how it fits the file. */
function judged(file: FileFacts, accountId: string, video: SourceVideo, facts: VideoFile | undefined) {
  return measured(accountId, video, facts).map(({ sizeBytes, durationMs, runId: _run, ...found }) => ({
    video: found as FoundVideo,
    match: matchKind(file, { title: found.title, sizeBytes, durationMs }),
  }));
}

/** A verdict as the search answers it; `next` is where a search that goes on reads. */
function answerOf(verdict: PageVerdict<FoundVideo>, next: Pick<FindCursor, 'channel' | 'after'>): FindAnswer {
  if (verdict.kind === 'found') return { state: 'found', video: verdict.video };
  if (verdict.kind === 'refused') return { state: 'refused', why: verdict.why };
  const { channel, after } = next;
  return { state: 'more', cursor: { channel, after, ...verdict.carried } };
}

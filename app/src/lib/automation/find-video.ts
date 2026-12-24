import 'server-only';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import { listSource, openSource, type SourceVideo } from '@/lib/automation/sources';
import { listAccounts, reachAccount } from '@/lib/publishing/accounts';
import { platformErrorKey, platformLogLine } from '@/lib/publishing/platform-error';
import type { FileFacts, FindAnswer, FindCursor, FoundVideo } from '@/lib/templates/content-repost/find';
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

  const source = await openSource(orgId, accountId);
  if (isFailure(source)) return source;
  const files = new Map<string, VideoFile>();
  const list = await listSource(orgId, source.sourceId, from.after, nowMs, { files, firstPageEveryMs: NEWEST_EVERY_MS });
  if (isFailure(list)) return list;
  // judged now, a list another request is reading could miss the newest upload
  if (list.busy && (from.after === null || list.videos.length === 0)) return { state: 'more', cursor: from, busy: true };
  // a page was read and brought nothing past the cursor
  if (list.videos.length === 0 && list.more) return { state: 'more', cursor: from };

  const near = list.videos.filter((video) => video.eligibility !== 'gone' && mayBeAsLong(video.seconds, file.durationMs));
  const titles = await measureRest(orgId, accountId, near, files);
  if (isFailure(titles)) return titles;
  const page = near.flatMap((video) => judged(file, accountId, { ...video, title: titles.get(video.videoId) || video.title }, files.get(video.videoId)));

  const pageMore = list.more && list.cursor !== null;
  const verdict = judgePage(page, from, !pageMore && from.channel === channels.length - 1);
  return answerOf(verdict, pageMore ? { channel: from.channel, after: list.cursor } : { channel: from.channel + 1, after: null });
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
    console.error(`[find] YouTube refused reading what videos' files measure: ${platformLogLine(described.error)}`);
    return fail(platformErrorKey(described.error));
  }
  for (const video of described.value) files.set(video.videoId, video.file);
  return new Map(described.value.map((video) => [video.videoId, video.title]));
}

/** A video with how it fits the file; nothing for one YouTube was asked about and no longer describes. */
function judged(file: FileFacts, accountId: string, video: SourceVideo, measured: VideoFile | undefined) {
  if (!measured) return [];
  // the file's own length first, then the listed one, as `judgeOwnership` takes them
  const durationMs = measured.durationMs ?? (video.seconds ? video.seconds * 1000 : null);
  const found: FoundVideo = { videoId: video.videoId, accountId, title: video.title, picture: `/api/channel-videos/${video.id}/picture` };
  return [{ video: found, match: matchKind(file, { title: video.title, sizeBytes: measured.sizeBytes, durationMs }) }];
}

/** A verdict as the search answers it; `next` is where a search that goes on reads. */
function answerOf(verdict: PageVerdict<FoundVideo>, next: Pick<FindCursor, 'channel' | 'after'>): FindAnswer {
  if (verdict.kind === 'found') return { state: 'found', video: verdict.video };
  if (verdict.kind === 'refused') return { state: 'refused', why: verdict.why };
  const { channel, after } = next;
  return { state: 'more', cursor: { channel, after, ...verdict.carried } };
}

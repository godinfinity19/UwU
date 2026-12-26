import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { googleErrorOf } from './google';
import { CHANNEL_ID, VIDEO_ID } from './ids';

/**
 * ── A source channel's uploads (ISSUES PRD-31, ADR-139 amendment #3) ─────────
 *
 * Full automation watches one YouTube channel the customer connected and chose as its source. With the channel
 * owner's own sign-in and the read scope Google verified (`youtube.readonly`, ISSUES W-142: no new scope, so no
 * new verification, Google's "Changes to approved app" read 2026-11-28), and nothing else, as the Data API's pages
 * read on 2026-11-26 (`docs/research/full-automation-sources.md` §2):
 *   · the channel's uploads are the playlist `channels.list` names (`contentDetails.relatedPlaylists.uploads`);
 *   · that list is read 50 items a call, newest first, at 1 unit a call (`playlistItems.list`);
 *   · what a video is (its length, who may watch, whether YouTube has processed it, whether it is live) comes from
 *     `videos.list`, up to 50 ids a call at 1 unit.
 * A video is worked on only when it is public, processed, not live (nor upcoming) and five minutes long or more
 * (PRD-31 answer 3); a value YouTube adds later reads as something these rules do not take. The token travels in a
 * header, never in an address, and nothing here logs an address, a token or a body.
 */

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
/** The most items one call of either list returns, which is also the source list's page (ADR-139 amendment #3). */
export const UPLOADS_PAGE_SIZE = 50;
/** The shortest video worked on (PRD-31 answer 3): a Short is always shorter. */
export const MIN_SOURCE_SECONDS = 5 * 60;

/** An uploads playlist: `UU` and the channel's 22 characters (any playlist id YouTube writes, kept to its alphabet). */
const PLAYLIST_ID = /^[A-Za-z0-9_-]{2,64}$/;
/** A page token is YouTube's own opaque word; only its alphabet goes back into an address. */
const PAGE_TOKEN = /^[A-Za-z0-9_-]{1,128}$/;
const TITLE_MAX = 300;

const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** An ISO 8601 duration as YouTube writes one (`PT#M#S`, `PT#H#M#S`, `P#DT#H#M#S`), in seconds; null for anything else. */
export function durationSeconds(text: string): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text);
  if (!match || text === 'P' || text.endsWith('T')) return null;
  const [days = '0', hours = '0', minutes = '0', seconds = '0'] = match.slice(1).map((part) => part ?? '0');
  return Number(days) * 86_400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

const PRIVACIES = ['public', 'unlisted', 'private'] as const;
const UPLOAD_STATUSES = ['uploaded', 'processed', 'failed', 'rejected', 'deleted'] as const;
const LIVE_STATES = ['none', 'live', 'upcoming'] as const;

export type SourcePrivacy = (typeof PRIVACIES)[number] | 'other';
export type SourceUploadStatus = (typeof UPLOAD_STATUSES)[number] | 'other';
export type SourceLive = (typeof LIVE_STATES)[number] | 'other';

/** A word YouTube writes, kept when it is one of `known` and read as `other` when it is not. */
function known<T extends string>(words: readonly T[], word: string): T | 'other' {
  return (words as readonly string[]).includes(word) ? (word as T) : 'other';
}

/** Who may watch a video, as `status.privacyStatus` says. */
export const privacyOf = (word: string): SourcePrivacy => known(PRIVACIES, word);
/** Whether a video is a broadcast, as `snippet.liveBroadcastContent` says. */
export const liveOf = (word: string): SourceLive => known(LIVE_STATES, word);

/** What decides whether a video is worked on. */
export type VideoGate = {
  readonly privacy: SourcePrivacy;
  readonly uploadStatus: SourceUploadStatus;
  readonly live: SourceLive;
  readonly seconds: number | null;
};

export type Eligibility = 'eligible' | 'short' | 'live' | 'not-public' | 'not-ready' | 'gone';

/** Whether a video is worked on, and if not, the one reason (PRD-31 answer 3), the strongest first. */
export function eligibilityOf(video: VideoGate): Eligibility {
  if (video.uploadStatus === 'failed' || video.uploadStatus === 'rejected' || video.uploadStatus === 'deleted') return 'gone';
  if (video.privacy !== 'public') return 'not-public';
  if (video.live !== 'none') return 'live';
  if (video.uploadStatus !== 'processed') return 'not-ready';
  if (video.seconds === null || video.seconds < MIN_SOURCE_SECONDS) return 'short';
  return 'eligible';
}

const channelAnswer = z.object({
  items: z
    .array(z.object({ id: z.string().regex(CHANNEL_ID), contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string().regex(PLAYLIST_ID) }) }) }))
    .max(10)
    .optional(),
});

export type UploadsPlaylist = { readonly channelId: string; readonly uploads: string };

/** The signed-in channel's uploads list, or null when the Google account has no channel. */
export async function readUploadsPlaylist(token: string): Promise<PlatformResult<UploadsPlaylist | null>> {
  const url = `${YOUTUBE_API}/channels?part=contentDetails&mine=true`;
  const answer = await platformCall({ url, method: 'GET', headers: bearer(token) }, channelAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  const channel = answer.value.items?.[0];
  return platformOk(channel ? { channelId: channel.id, uploads: channel.contentDetails.relatedPlaylists.uploads } : null);
}

const pageAnswer = z.object({
  nextPageToken: z.string().regex(PAGE_TOKEN).optional(),
  items: z
    .array(
      z.object({
        contentDetails: z.object({ videoId: z.string().regex(VIDEO_ID), videoPublishedAt: z.iso.datetime({ offset: true }).optional() }),
        snippet: z.object({ title: z.string().max(TITLE_MAX * 4) }).optional(),
      }),
    )
    .max(UPLOADS_PAGE_SIZE)
    .optional(),
});

/** A video as the uploads list names it. */
export type ListedVideo = { readonly videoId: string; readonly title: string; readonly publishedAt: string };
export type UploadsPage = { readonly videos: readonly ListedVideo[]; readonly next: string | null };

const titleOf = (title: string | undefined): string => oneLine(title ?? '').slice(0, TITLE_MAX);

/**
 * One page of the uploads list, newest first, from the page token it was handed (null for the first page). Each video
 * appears once; an item with no publication time (a video still private, or deleted) is not a video to list.
 */
export async function readUploadsPage(token: string, playlistId: string, pageToken: string | null): Promise<PlatformResult<UploadsPage>> {
  if (!PLAYLIST_ID.test(playlistId)) return platformFail({ kind: 'malformed', detail: 'An uploads list id was not one.' });
  if (pageToken !== null && !PAGE_TOKEN.test(pageToken)) return platformFail({ kind: 'malformed', detail: 'A page token was not one.' });
  const query = new URLSearchParams({ part: 'contentDetails,snippet', playlistId, maxResults: String(UPLOADS_PAGE_SIZE) });
  if (pageToken !== null) query.set('pageToken', pageToken);
  const answer = await platformCall({ url: `${YOUTUBE_API}/playlistItems?${query}`, method: 'GET', headers: bearer(token) }, pageAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  const seen = new Set<string>();
  const videos: ListedVideo[] = [];
  for (const item of answer.value.items ?? []) {
    const { videoId, videoPublishedAt } = item.contentDetails;
    if (!videoPublishedAt || seen.has(videoId)) continue;
    seen.add(videoId);
    videos.push({ videoId, title: titleOf(item.snippet?.title), publishedAt: new Date(videoPublishedAt).toISOString() });
  }
  return platformOk({ videos, next: answer.value.nextPageToken ?? null });
}

const factsAnswer = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(VIDEO_ID),
        snippet: z.object({
          title: z.string().max(TITLE_MAX * 4),
          publishedAt: z.iso.datetime({ offset: true }),
          liveBroadcastContent: z.string().max(40),
          channelId: z.string().max(64).optional(),
        }),
        contentDetails: z.object({ duration: z.string().max(40) }),
        status: z.object({ uploadStatus: z.string().max(40), privacyStatus: z.string().max(40) }),
        // asked for only with `files`; only the video's owner is told, and both numbers come as strings
        fileDetails: z.object({ fileSize: z.string().max(40).optional(), durationMs: z.string().max(40).optional() }).optional(),
      }),
    )
    .max(UPLOADS_PAGE_SIZE)
    .optional(),
});

/** A whole number YouTube writes as a string, below `Number.MAX_SAFE_INTEGER`: bytes or milliseconds. */
const WHOLE = /^\d{1,15}$/;
/** A file's size or length as a number; "0" says nothing about the file, so it reads as none. */
const measureOf = (text: string | undefined): number | null => (text !== undefined && WHOLE.test(text) ? Number(text) || null : null);

/** The channel YouTube names; anything that is not a channel's id reads as none. */
const channelOf = (id: string | undefined): string | null => (id !== undefined && CHANNEL_ID.test(id) ? id : null);

/**
 * What decides whether a video is worked on, with its title, its publication time and the channel that made it: null
 * where YouTube named none, which is nobody's.
 */
export type VideoFacts = ListedVideo & VideoGate & { readonly channelId: string | null };
/** The original file of a video as YouTube measured it, each number null where it gave none. */
export type VideoFile = { readonly sizeBytes: number | null; readonly durationMs: number | null };
export type VideoFactsWithFile = VideoFacts & { readonly file: VideoFile };

/**
 * The facts of up to fifty videos, in one call. A video YouTube no longer returns (removed, or made private for
 * everyone but its owner) is simply absent; the caller marks what it asked about and did not get back. With
 * `files` each also says what its file measures, which only the channel's own sign-in is told.
 */
export function readVideoFacts(token: string, videoIds: readonly string[], options: { files: true }): Promise<PlatformResult<VideoFactsWithFile[]>>;
export function readVideoFacts(token: string, videoIds: readonly string[], options?: { files?: boolean }): Promise<PlatformResult<VideoFacts[]>>;
export async function readVideoFacts(token: string, videoIds: readonly string[], options: { files?: boolean } = {}): Promise<PlatformResult<VideoFacts[]>> {
  if (videoIds.length === 0) return platformOk([]);
  if (videoIds.length > UPLOADS_PAGE_SIZE || !videoIds.every((id) => VIDEO_ID.test(id))) {
    return platformFail({ kind: 'malformed', detail: 'A list of video ids was not one.' });
  }
  const part = options.files ? 'snippet,contentDetails,status,fileDetails' : 'snippet,contentDetails,status';
  const query = new URLSearchParams({ part, id: videoIds.join(','), maxResults: String(UPLOADS_PAGE_SIZE) });
  const answer = await platformCall({ url: `${YOUTUBE_API}/videos?${query}`, method: 'GET', headers: bearer(token) }, factsAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  return platformOk(
    (answer.value.items ?? []).map((item) => ({
      videoId: item.id,
      title: titleOf(item.snippet.title),
      publishedAt: new Date(item.snippet.publishedAt).toISOString(),
      channelId: channelOf(item.snippet.channelId),
      seconds: durationSeconds(item.contentDetails.duration),
      privacy: privacyOf(item.status.privacyStatus),
      uploadStatus: known(UPLOAD_STATUSES, item.status.uploadStatus),
      live: liveOf(item.snippet.liveBroadcastContent),
      ...(options.files ? { file: { sizeBytes: measureOf(item.fileDetails?.fileSize), durationMs: measureOf(item.fileDetails?.durationMs) } } : {}),
    })),
  );
}

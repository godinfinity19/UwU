import 'server-only';

import { z } from 'zod';

import { release, sized, type ClipBytes } from '@/lib/publishing/clip-bytes';
import type { YouTubePrivacy } from '@/lib/publishing/options/limits';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer, platformCall } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { googleErrorOf } from './google';

/**
 * ── A clip on YouTube (ADR-118) ──────────────────────────────────────────────
 *
 * The YouTube Data API v3, as its pages read on 2026-11-18:
 *   · the channel a person signed in with: `channels.list` with `mine=true`;
 *   · an upload: `videos.insert` through the resumable protocol, the metadata first (a session opened at Google's
 *     upload host, its address in `Location`), then the clip's bytes in one request at their declared length;
 *     a vertical clip of 3 minutes or less is a Short by itself (there is no flag);
 *   · native scheduling: `status.publishAt` while the video is private and has never been published;
 *   · where a video stands: `videos.list` `part=status` (`uploadStatus`: uploaded, processed, failed, rejected,
 *     deleted); a scheduled one is taken down with `videos.delete`.
 * Since 2026-11-02 an unreviewed project's uploads are no longer kept private (the API's revision history), and
 * `videos.insert` has a bucket of its own, 100 a day for the whole project. The token travels in a header, never
 * in an address, and nothing here logs an address, a token or a body.
 */

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD_START = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const UPLOAD_HOST = 'www.googleapis.com';
const UPLOAD_PATH = '/upload/youtube/v3/videos';
/** How long one clip's upload may take in all: tens of megabytes at a slow link, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const START_TIMEOUT_MS = 15_000;

/** A channel id: `UC` and 22 more. */
export const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
/** A video id: 11 characters. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

const channelAnswer = z.object({
  items: z
    .array(z.object({ id: z.string().regex(CHANNEL_ID), snippet: z.object({ title: z.string().max(300), customUrl: z.string().max(120).optional() }) }))
    .max(10)
    .optional(),
});

export type OwnChannel = { readonly id: string; readonly title: string; readonly handle: string | null };

/** The channel of the person who signed in, or null when their Google account has none. */
export async function readOwnChannel(token: string): Promise<PlatformResult<OwnChannel | null>> {
  const answer = await platformCall({ url: `${YOUTUBE_API}/channels?part=snippet&mine=true`, method: 'GET', headers: bearer(token) }, channelAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  const channel = answer.value.items?.[0];
  return platformOk(channel ? { id: channel.id, title: oneLine(channel.snippet.title), handle: channel.snippet.customUrl ? oneLine(channel.snippet.customUrl) : null } : null);
}

/** What a person chose for a video, as the window and the server's schema read it (`lib/publishing/options`). */
export type YouTubeVideoFields = {
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacy: YouTubePrivacy;
  /** an instant when YouTube publishes it; the video stays private until then */
  readonly publishAt: string | null;
  readonly madeForKids: boolean;
  /** realistic altered or synthetic content, as YouTube asks creators to say */
  readonly syntheticMedia: boolean;
};

/** The video resource `videos.insert` is sent: a scheduled video is private until its time, as YouTube requires. Exported for its tests. */
export function youtubeInsertBody(fields: YouTubeVideoFields): Record<string, unknown> {
  const status: Record<string, unknown> = {
    privacyStatus: fields.publishAt ? 'private' : fields.privacy,
    selfDeclaredMadeForKids: fields.madeForKids,
    containsSyntheticMedia: fields.syntheticMedia,
  };
  if (fields.publishAt) status.publishAt = fields.publishAt;
  const snippet: Record<string, unknown> = { title: fields.title, description: fields.description };
  if (fields.tags.length > 0) snippet.tags = [...fields.tags];
  return { snippet, status };
}

/** Whether an address Google handed back is its own upload session, before a token or a clip is sent to it. Exported for its tests. */
export function isUploadSession(location: string | null): location is string {
  if (!location) return false;
  try {
    const url = new URL(location);
    return url.protocol === 'https:' && url.hostname === UPLOAD_HOST && url.pathname === UPLOAD_PATH && url.searchParams.has('upload_id');
  } catch {
    return false;
  }
}

const insertedAnswer = z.object({ id: z.string().regex(VIDEO_ID) });

/** A clip uploaded as a video with what was chosen: the session opened with its metadata, then its bytes. */
export async function uploadYouTubeVideo(input: { readonly token: string; readonly fields: YouTubeVideoFields; readonly clip: ClipBytes }): Promise<PlatformResult<{ readonly videoId: string }>> {
  let start: Response;
  try {
    start = await fetch(UPLOAD_START, {
      method: 'POST',
      headers: {
        ...bearer(input.token),
        accept: 'application/json',
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-length': String(input.clip.length),
        'x-upload-content-type': 'video/mp4',
      },
      body: JSON.stringify(youtubeInsertBody(input.fields)),
      redirect: 'manual',
      signal: AbortSignal.timeout(START_TIMEOUT_MS),
    });
  } catch (error) {
    await release(input.clip);
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }
  if (!start.ok) {
    await release(input.clip);
    const refused = await platformAnswer(start, z.unknown(), googleErrorOf);
    return refused.ok ? platformFail({ kind: 'malformed', detail: 'Google opened no upload session.' }) : refused;
  }
  const session = start.headers.get('location');
  await start.body?.cancel().catch(() => undefined);
  if (!isUploadSession(session)) {
    await release(input.clip);
    return platformFail({ kind: 'malformed', detail: 'Google gave an upload address that is not its own.' });
  }
  return sendYouTubeBytes(session, input.token, input.clip);
}

/** The clip's bytes into the session, from its first byte, in one request at their declared length. */
async function sendYouTubeBytes(session: string, token: string, clip: ClipBytes): Promise<PlatformResult<{ readonly videoId: string }>> {
  let res: Response;
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: 'PUT',
      headers: { ...bearer(token), accept: 'application/json', 'content-type': 'video/mp4' },
      body: sized(clip),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      duplex: 'half',
    };
    res = await fetch(session, init);
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  const answer = await platformAnswer(res, insertedAnswer, googleErrorOf);
  return answer.ok ? platformOk({ videoId: answer.value.id }) : answer;
}

const UPLOAD_STATES = ['uploaded', 'processed', 'failed', 'rejected', 'deleted'] as const;

const videoAnswer = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(VIDEO_ID),
        status: z.object({
          uploadStatus: z.string().max(40),
          failureReason: z.string().max(100).optional(),
          rejectionReason: z.string().max(100).optional(),
          privacyStatus: z.string().max(40).optional(),
          publishAt: z.string().max(40).optional(),
        }),
      }),
    )
    .max(5)
    .optional(),
});

export type YouTubeState = 'processing' | 'scheduled' | 'published' | 'failed';

export type YouTubeProgress = { readonly state: YouTubeState; readonly reason: string | null };

type VideoStatus = NonNullable<z.infer<typeof videoAnswer>['items']>[number]['status'];

/** Where a video stands from its status: still processing, held for its time, up, or refused. Exported for its tests. */
export function youtubeStateOf(status: VideoStatus | undefined): YouTubeProgress {
  if (!status) return { state: 'failed', reason: 'the video is no longer on YouTube' };
  const upload = (UPLOAD_STATES as readonly string[]).includes(status.uploadStatus) ? status.uploadStatus : 'uploaded';
  if (upload === 'failed' || upload === 'rejected' || upload === 'deleted') {
    return { state: 'failed', reason: status.failureReason ?? status.rejectionReason ?? upload };
  }
  if (upload === 'uploaded') return { state: 'processing', reason: null };
  if (status.privacyStatus === 'private' && status.publishAt) return { state: 'scheduled', reason: null };
  return { state: 'published', reason: null };
}

/** Where one video stands on YouTube now. */
export async function youtubeProgress(videoId: string, token: string): Promise<PlatformResult<YouTubeProgress>> {
  if (!VIDEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const answer = await platformCall({ url: `${YOUTUBE_API}/videos?part=status&id=${videoId}`, method: 'GET', headers: bearer(token) }, videoAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  return platformOk(youtubeStateOf(answer.value.items?.[0]?.status));
}

/** A scheduled video taken down before its time. */
export async function deleteYouTubeVideo(videoId: string, token: string): Promise<PlatformResult<void>> {
  if (!VIDEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const answer = await platformCall({ url: `${YOUTUBE_API}/videos?id=${videoId}`, method: 'DELETE', headers: bearer(token) }, z.unknown(), googleErrorOf);
  return answer.ok ? platformOk(undefined) : answer;
}

/** A video's address on YouTube; a vertical clip opens as a Short from it. */
export function youtubeLink(videoId: string): string | null {
  return VIDEO_ID.test(videoId) ? `https://www.youtube.com/watch?v=${videoId}` : null;
}

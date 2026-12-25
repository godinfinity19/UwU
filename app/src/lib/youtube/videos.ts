import 'server-only';

import { z } from 'zod';

import { isAccountPictureUrl } from '@/lib/publishing/account-picture-url';
import { release, sendResumable, type ClipBytes, type Reopen, type StretchAnswer } from '@/lib/publishing/clip-bytes';
import { askAfterLoss } from '@/lib/publishing/lost-answer';
import type { YouTubeLicense, YouTubePrivacy } from '@/lib/publishing/options/limits';
import { platformFail, platformOk, saidNo, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer, platformCall } from '@/lib/publishing/platform-http';
import { carrying } from '@/lib/publishing/sized-body';
import { oneLine } from '@/lib/text';

import { googleErrorOf } from './google';
import { CHANNEL_ID, VIDEO_ID } from './ids';

/**
 * ── A clip on YouTube (ADR-118) ──────────────────────────────────────────────
 *
 * The YouTube Data API v3, as its pages read on 2026-11-18:
 *   · the channel a person signed in with: `channels.list` with `mine=true`;
 *   · an upload: `videos.insert` through the resumable protocol, the metadata first (a session opened at Google's
 *     upload host, its address in `Location`), then the clip's bytes at their declared length, in one request when
 *     they fit in one and in stretches named in `Content-Range` when they do not (BUG-61; the protocol's chunks,
 *     read 2026-12-17); a request whose answer was lost is asked about at the same session before anything is sent
 *     again (BUG-72, read 2026-12-22);
 *     a vertical clip of 3 minutes or less is a Short by itself (there is no flag);
 *   · where a video stands: `videos.list` `part=status` (`uploadStatus`: uploaded, processed, failed, rejected,
 *     deleted);
 *   · its thumbnail: `thumbnails.set`, the picture's bytes, once the video is processed (read 2026-12-05, ADR-151).
 * Nothing here schedules or deletes a video: `videos.delete` needs a broader scope than the sign-in asks for, so a
 * video for later is held by the control plane and uploaded at its time (ADR-129, BUG-38).
 * Since 2026-11-02 an unreviewed project's uploads are no longer kept private (the API's revision history), and
 * `videos.insert` has a bucket of its own, 100 a day for the whole project. The token travels in a header, never
 * in an address, and nothing here logs an address, a token or a body.
 */

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD_START = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable';
const UPLOAD_HOST = 'www.googleapis.com';
const UPLOAD_PATH = '/upload/youtube/v3/videos';
/** How long one request of a clip's upload may take: up to 95 MiB at a slow link, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const START_TIMEOUT_MS = 15_000;


const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** One size of a channel's picture, as `snippet.thumbnails` names it; an address too long to be one is dropped, not refused. */
const thumbnail = z.object({ url: z.string() }).optional().catch(undefined);

const channelAnswer = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(CHANNEL_ID),
        snippet: z.object({
          title: z.string().max(300),
          customUrl: z.string().max(120).optional(),
          thumbnails: z.object({ default: thumbnail, medium: thumbnail }).optional().catch(undefined),
        }),
      }),
    )
    .max(10)
    .optional(),
});

/** A channel as the person who signed in owns it: its id, its title, its handle and the address of its picture. */
export type OwnChannel = { readonly id: string; readonly title: string; readonly handle: string | null; readonly picture: string | null };

type Thumbnails = { readonly default?: { readonly url: string }; readonly medium?: { readonly url: string } };

/**
 * The channel picture shown beside its name: the 240-pixel size, else the 88-pixel one, kept only when its address is
 * on one of YouTube's picture hosts (`account-picture-url.ts`). Exported for its tests.
 */
export function channelPictureOf(thumbnails: Thumbnails | undefined): string | null {
  for (const size of [thumbnails?.medium, thumbnails?.default]) {
    if (size && isAccountPictureUrl(size.url)) return size.url;
  }
  return null;
}

/**
 * The channel of the person who signed in, or null when their Google account has none. Its picture comes in the same
 * answer (`part=snippet`), so naming the channel with its picture costs no more quota than naming it.
 */
export async function readOwnChannel(token: string): Promise<PlatformResult<OwnChannel | null>> {
  const answer = await platformCall({ url: `${YOUTUBE_API}/channels?part=snippet&mine=true`, method: 'GET', headers: bearer(token) }, channelAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  const channel = answer.value.items?.[0];
  if (!channel) return platformOk(null);
  const { title, customUrl, thumbnails } = channel.snippet;
  return platformOk({ id: channel.id, title: oneLine(title), handle: customUrl ? oneLine(customUrl) : null, picture: channelPictureOf(thumbnails) });
}

/** What a person chose for a video, as the window and the server's schema read it (`lib/publishing/options`). */
export type YouTubeVideoFields = {
  readonly title: string;
  /** the words with their hashtags, as they are sent */
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacy: YouTubePrivacy;
  readonly madeForKids: boolean;
  /** realistic altered or synthetic content, as YouTube asks creators to say */
  readonly syntheticMedia: boolean;
  /** null leaves the channel's default category */
  readonly category: string | null;
  readonly license: YouTubeLicense;
  readonly paidPromotion: boolean;
  readonly notifySubscribers: boolean;
  /** the language the title and the description are in, as YouTube lists it; null when nobody said */
  readonly language: string | null;
  /** the title and the description in other languages, each description with its hashtags, as they are sent */
  readonly translations: readonly { readonly language: string; readonly title: string; readonly description: string }[];
};

/**
 * The video resource `videos.insert` is sent, with what was chosen (ADR-153). A paid promotion is declared only when it
 * is there: left out, the declaration stays unset, as the reference says, instead of saying "none" for the person.
 * The words in other languages go under their codes (`localizations`), beside the language the title itself is in
 * (`snippet.defaultLanguage`), which the reference asks for once there is another (read 2026-12-09, ADR-155).
 * Exported for its tests.
 */
export function youtubeInsertBody(fields: YouTubeVideoFields): Record<string, unknown> {
  const status: Record<string, unknown> = {
    privacyStatus: fields.privacy,
    selfDeclaredMadeForKids: fields.madeForKids,
    containsSyntheticMedia: fields.syntheticMedia,
    license: fields.license,
  };
  const snippet: Record<string, unknown> = { title: fields.title, description: fields.description };
  if (fields.tags.length > 0) snippet.tags = [...fields.tags];
  if (fields.category) snippet.categoryId = fields.category;
  if (fields.language) snippet.defaultLanguage = fields.language;
  const body: Record<string, unknown> = { snippet, status };
  if (fields.paidPromotion) body.paidProductPlacementDetails = { hasPaidProductPlacement: true };
  if (fields.translations.length > 0) {
    body.localizations = Object.fromEntries(fields.translations.map(({ language, title, description }) => [language, { title, description }]));
  }
  return body;
}

/**
 * Where an upload session is opened: every part the body holds is named in `part` (the reference asks it), and the
 * subscribers are left unnotified only when the person asked. Exported for its tests.
 */
export function uploadStartUrl(fields: YouTubeVideoFields): string {
  const url = new URL(UPLOAD_START);
  const parts = ['snippet', 'status', ...(fields.paidPromotion ? ['paidProductPlacementDetails'] : []), ...(fields.translations.length > 0 ? ['localizations'] : [])];
  url.searchParams.set('part', parts.join(','));
  if (!fields.notifySubscribers) url.searchParams.set('notifySubscribers', 'false');
  return url.toString();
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

type Inserted = { readonly videoId: string };

export type YouTubeUpload = {
  readonly token: string;
  readonly fields: YouTubeVideoFields;
  readonly clip: ClipBytes;
  /** the clip opened again, for an upload that was cut to go on from what Google holds */
  readonly reopen?: Reopen;
  /** how long Google is given before each ask about a lost answer (`ASK_WAITS_MS`); tests give none */
  readonly askWaitsMs?: readonly number[];
};

/**
 * A clip uploaded as a video with what was chosen: the session opened with its metadata, then its bytes. A session
 * makes one video however often it is asked, so a cut upload goes on in its own and never opens a second, which would
 * also spend a second of the project's 100 uploads a day.
 */
export async function uploadYouTubeVideo(input: YouTubeUpload): Promise<PlatformResult<Inserted>> {
  let start: Response;
  try {
    start = await fetch(uploadStartUrl(input.fields), {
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
  const upload: Session = { url: session, token: input.token, total: input.clip.length };
  return sendResumable(
    input.clip,
    async (stretch, from) => {
      const answer = await putStretch(upload, stretch, from);
      if (answer.kind !== 'failed' || saidNo(answer.error)) return answer;
      return (await askSession(upload, from, input.askWaitsMs)) ?? answer;
    },
    input.reopen,
  );
}

/** An upload under way: Google's address for it, the token, and the clip's whole length. */
type Session = { readonly url: string; readonly token: string; readonly total: number };

/** Google's answer to a stretch that is not the clip's last: it holds part of the clip, named in `Range`. */
const RESUME_INCOMPLETE = 308;

/**
 * The bytes Google holds, from a `308`'s `Range` (`bytes=0-N` holds N + 1): none when it names none, as its page says
 * of an upload that has received nothing, and null when it names anything but a range from the clip's first byte.
 * Exported for its tests.
 */
export function keptOf(range: string | null): number | null {
  if (range === null) return 0;
  const match = /^bytes=0-([0-9]{1,15})$/.exec(range.trim());
  return match ? Number(match[1]) + 1 : null;
}

/** A `PUT` to an upload's session: what it carries of the clip, as `Content-Range` names it, and how long it may take. An ask carries none. */
type SessionPut = { readonly range: string; readonly stretch: ClipBytes | null; readonly timeoutMs: number };

/** One request to an upload's session: `308` with what Google holds of the clip, or the video once it has it all. */
async function putToSession({ url, token }: Session, { range, stretch, timeoutMs }: SessionPut): Promise<StretchAnswer<Inserted>> {
  let res: Response;
  try {
    const request = {
      method: 'PUT',
      headers: { ...bearer(token), accept: 'application/json', ...(stretch ? { 'content-type': 'video/mp4' } : {}), 'content-range': range },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    } as const;
    res = await fetch(url, stretch ? carrying(stretch, request) : { ...request, body: new Uint8Array(0) });
  } catch (error) {
    return { kind: 'failed', error: { kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' } };
  }
  if (res.status === RESUME_INCOMPLETE) {
    await res.body?.cancel().catch(() => undefined);
    const kept = keptOf(res.headers.get('range'));
    return kept === null ? { kind: 'failed', error: { kind: 'malformed', detail: 'Google named the bytes it holds as no range of the clip.' } } : { kind: 'kept', kept };
  }
  const answer = await platformAnswer(res, insertedAnswer, googleErrorOf);
  return answer.ok ? { kind: 'done', value: { videoId: answer.value.id } } : { kind: 'failed', error: answer.error };
}

/** One stretch of the clip into its session, its place named in `Content-Range`. */
const putStretch = (session: Session, stretch: ClipBytes, from: number): Promise<StretchAnswer<Inserted>> =>
  putToSession(session, { range: `bytes ${from}-${from + stretch.length - 1}/${session.total}`, stretch, timeoutMs: UPLOAD_TIMEOUT_MS });

/**
 * What became of an upload whose request from byte `from` got no answer, or an error of Google's own: the session is
 * asked with an empty `PUT`, which a finished upload answers as it did the first time, with its video. Holding more
 * than before, the upload can go on from there; null when Google could not say, or holds nothing of the request, and
 * then what the request itself met stands.
 */
async function askSession(session: Session, from: number, waitsMs?: readonly number[]): Promise<StretchAnswer<Inserted> | null> {
  let kept = from;
  const said = await askAfterLoss<StretchAnswer<Inserted>>(async () => {
    const answer = await putToSession(session, { range: `bytes */${session.total}`, stretch: null, timeoutMs: START_TIMEOUT_MS });
    if (answer.kind === 'kept') kept = answer.kept;
    const settled = answer.kind === 'done' || (answer.kind === 'failed' && saidNo(answer.error));
    return settled ? answer : null;
  }, waitsMs);
  if (said) return said.kind === 'done' ? said : null;
  return kept > from && kept < session.total ? { kind: 'kept', kept } : null;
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
        }),
      }),
    )
    .max(5)
    .optional(),
});

export type YouTubeState = 'processing' | 'published' | 'failed';

export type YouTubeProgress = { readonly state: YouTubeState; readonly reason: string | null };

type VideoStatus = NonNullable<z.infer<typeof videoAnswer>['items']>[number]['status'];

/** Where a video stands from its status: still processing, up, or refused. Exported for its tests. */
export function youtubeStateOf(status: VideoStatus | undefined): YouTubeProgress {
  if (!status) return { state: 'failed', reason: 'the video is no longer on YouTube' };
  const upload = (UPLOAD_STATES as readonly string[]).includes(status.uploadStatus) ? status.uploadStatus : 'uploaded';
  if (upload === 'failed' || upload === 'rejected' || upload === 'deleted') {
    return { state: 'failed', reason: status.failureReason ?? status.rejectionReason ?? upload };
  }
  if (upload === 'uploaded') return { state: 'processing', reason: null };
  return { state: 'published', reason: null };
}

/** Where one video stands on YouTube now. */
export async function youtubeProgress(videoId: string, token: string): Promise<PlatformResult<YouTubeProgress>> {
  if (!VIDEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const answer = await platformCall({ url: `${YOUTUBE_API}/videos?part=status&id=${videoId}`, method: 'GET', headers: bearer(token) }, videoAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  return platformOk(youtubeStateOf(answer.value.items?.[0]?.status));
}

const THUMBNAIL_SET = 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set';
const THUMBNAIL_TIMEOUT_MS = 30_000;
const thumbnailAnswer = z.object({ items: z.array(z.object({}).passthrough()).max(5).optional() });

/**
 * A video's thumbnail set to a picture (`thumbnails.set`, ADR-151): the picture's own bytes, posted to Google's upload
 * host under the `youtube.upload` scope the sign-in already asks for. YouTube's page asks a Short's thumbnail to be
 * set only once the video is processed, so the channel calls this then. A 403 is YouTube's word that this channel may
 * not set one (an unverified channel, or one YouTube has not opened Shorts thumbnails to): the video keeps the frame
 * YouTube chose. 50 units of the project's daily quota.
 */
export async function setYouTubeThumbnail(videoId: string, token: string, picture: Uint8Array, type: 'image/jpeg' | 'image/png'): Promise<PlatformResult<null>> {
  if (!VIDEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'A video id was not one.' });
  let res: Response;
  try {
    res = await fetch(`${THUMBNAIL_SET}?videoId=${videoId}`, {
      method: 'POST',
      headers: { ...bearer(token), accept: 'application/json', 'content-type': type },
      body: picture,
      redirect: 'manual',
      signal: AbortSignal.timeout(THUMBNAIL_TIMEOUT_MS),
    });
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  const answer = await platformAnswer(res, thumbnailAnswer, googleErrorOf);
  return answer.ok ? platformOk(null) : answer;
}

/** A video's address on YouTube; a vertical clip opens as a Short from it. */
export function youtubeLink(videoId: string): string | null {
  return VIDEO_ID.test(videoId) ? `https://www.youtube.com/watch?v=${videoId}` : null;
}

import 'server-only';

import { z } from 'zod';

import { partReader, partsFailure, release, type ClipBytes } from '@/lib/publishing/clip-bytes';
import { FACEBOOK } from '@/lib/publishing/options/limits';

import { GRAPH_ID, graphCall, graphMultipart, metaFail, metaOk, type MetaAuth, type MetaResult } from './graph';
import {
  facebookLink,
  reelStatusAnswer,
  reelTargeting,
  stoppedAtMeta,
  stopReasonOf,
  type Progress,
  type PublishState,
  type ReelAudience,
  type ReelStatus,
} from './reels';

/**
 * ── A clip as a video on a Facebook Page (PRD-37) ────────────────────────────
 *
 * A clip a Reel refuses (a Page Reel is 3 to 90 seconds) goes up through the Page's `/videos` edge, in the chunked
 * upload its reference names (read 2026-12-15): `upload_phase=start` with the file's size answers the video, the
 * session and the first window of bytes Meta wants; a `transfer` per window carries that window's bytes as
 * `video_file_chunk` and answers the next window, until a window's start and end meet; then `finish` carries the
 * words. Every phase goes to Meta's video host. The clip comes from the engine as a stream and is read one window at
 * a time, never held whole, so a window the clip cannot fill (past its end, not where the last one ended, or larger
 * than one part may be) stops the upload before a byte more is read or sent.
 */

/** The most one window may hold: Meta names each window's size, and a Worker holds one window at a time. */
const PART_BYTES_MAX = 32 * 1024 * 1024;
/** How long one window may take: 32 MB at a slow link. */
const PART_TIMEOUT_MS = 5 * 60_000;
/** The most windows one clip is sent in: Meta's largest video, 2 GB, in windows of 512 KB. */
const PARTS_MAX = 4096;

/** An offset as Meta writes it: a number, or a number in a string. */
const offset = z.union([z.string().regex(/^[0-9]{1,15}$/).transform(Number), z.number().int().nonnegative()]);
const sessionId = z.string().regex(/^[0-9A-Za-z_-]{1,100}$/);
const startAnswer = z.object({ video_id: z.string().regex(GRAPH_ID), upload_session_id: sessionId, start_offset: offset, end_offset: offset });
const windowAnswer = z.object({ start_offset: offset, end_offset: offset });
const finishAnswer = z.object({ success: z.literal(true) });

/** The bytes Meta asks for next: from `start`, up to but not including `end`. */
type Window = { readonly start: number; readonly end: number };

export type PageVideoInput = {
  readonly pageId: string;
  readonly auth: MetaAuth;
  readonly clip: ClipBytes;
  readonly description: string;
  readonly title?: string;
  /** when Meta publishes it, in milliseconds since the epoch; none publishes it once it is processed */
  readonly scheduledAt?: number;
  readonly audience?: ReelAudience;
};

/**
 * The finish call's form: the session, the words, and what the person chose. A video for later stays unpublished
 * until Meta publishes it at its time, in whole seconds. Exported for its tests.
 */
export function pageVideoFinishParams(session: string, input: Omit<PageVideoInput, 'pageId' | 'auth' | 'clip'>): Record<string, string> {
  const params: Record<string, string> = { upload_phase: 'finish', upload_session_id: session, description: input.description };
  if (input.title) params.title = input.title;
  if (input.scheduledAt !== undefined) {
    params.published = 'false';
    params.scheduled_publish_time = String(Math.floor(input.scheduledAt / 1000));
  }
  const targeting = reelTargeting(input.audience);
  if (targeting) params.targeting = targeting;
  return params;
}

/** Why a window Meta named cannot be filled from where the upload stands, or null when it can. */
function unfillable(window: Window, sent: number, length: number): string | null {
  if (window.start !== sent) return `Meta asked for bytes from ${window.start} after ${sent} were sent.`;
  if (window.end < window.start || window.end > length) return `Meta asked for bytes up to ${window.end} of a clip of ${length}.`;
  if (window.end - window.start > PART_BYTES_MAX) return `Meta asked for a window of ${window.end - window.start} bytes, more than one is sent in.`;
  return null;
}

/** The clip's bytes, a window at a time, as Meta names them, until it says it has them all; the clip is let go after. */
async function sendWindows(input: PageVideoInput, path: string, session: string, first: Window): Promise<MetaResult<void>> {
  const parts = partReader(input.clip);
  let window = first;
  let sent = 0;
  try {
    for (let count = 0; window.start < window.end; count += 1) {
      const problem = count >= PARTS_MAX ? 'Meta asked for more windows than a clip is sent in.' : unfillable(window, sent, input.clip.length);
      if (problem) return metaFail({ kind: 'malformed', detail: problem });
      const bytes = await parts.read(window.end - window.start);
      const answer = await graphMultipart(
        {
          path,
          host: 'video',
          timeoutMs: PART_TIMEOUT_MS,
          fields: { upload_phase: 'transfer', upload_session_id: session, start_offset: String(window.start) },
          file: { field: 'video_file_chunk', name: 'clip.mp4', type: 'application/octet-stream', bytes },
          auth: input.auth,
        },
        windowAnswer,
      );
      if (!answer.ok) return answer;
      sent = window.end;
      window = { start: answer.value.start_offset, end: answer.value.end_offset };
    }
    if (window.start !== sent || sent !== input.clip.length) {
      return metaFail({ kind: 'malformed', detail: `Meta ended the upload at ${window.start} of ${input.clip.length} bytes.` });
    }
    return metaOk(undefined);
  } catch (error) {
    return metaFail(partsFailure(error));
  } finally {
    await parts.close();
  }
}

/**
 * A clip as a video on a Page: start, a transfer per window Meta names, finish. Meta processes it after;
 * `pageVideoProgress` says when it is up. A clip that will not be sent is let go.
 */
export async function publishPageVideo(input: PageVideoInput): Promise<MetaResult<{ videoId: string }>> {
  if (!GRAPH_ID.test(input.pageId) || input.clip.length > FACEBOOK.videoBytesMax) {
    await release(input.clip);
    return metaFail({ kind: 'malformed', detail: GRAPH_ID.test(input.pageId) ? 'A Page video is 2 GB at most.' : 'A Page id was not one.' });
  }
  const path = `/${input.pageId}/videos`;
  const start = await graphCall({ method: 'POST', host: 'video', path, params: { upload_phase: 'start', file_size: String(input.clip.length) }, auth: input.auth }, startAnswer);
  if (!start.ok) {
    await release(input.clip);
    return start;
  }
  const { video_id: videoId, upload_session_id: session, start_offset: from, end_offset: to } = start.value;
  const sent = await sendWindows(input, path, session, { start: from, end: to });
  if (!sent.ok) return sent;
  const finish = await graphCall({ method: 'POST', host: 'video', path, params: pageVideoFinishParams(session, input), auth: input.auth }, finishAnswer);
  return finish.ok ? metaOk({ videoId }) : finish;
}

const videoAnswer = reelStatusAnswer.extend({ published: z.boolean().optional() });

/**
 * Where a Page video stands: failed once Meta stopped it, up once Meta has processed it (`ready`) and it is published,
 * processing otherwise (a video held unpublished for its time is Meta's until then). A Reel's publishing phase is
 * not relied on: nothing on Meta's pages says a Page video reports one. Exported for its tests.
 */
export function pageVideoStateOf(status: ReelStatus | undefined, published: boolean | undefined): PublishState {
  if (stoppedAtMeta(status)) return 'failed';
  return status?.video_status === 'ready' && published === true ? 'published' : 'processing';
}

/** Where a Page video is, its link once it is up, and Meta's own words for why it stopped one (for the server's log). */
export async function pageVideoProgress(videoId: string, auth: MetaAuth): Promise<MetaResult<Progress>> {
  if (!GRAPH_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${videoId}`, params: { fields: 'status,permalink_url,published' }, auth }, videoAnswer);
  if (!read.ok) return read;
  const state = pageVideoStateOf(read.value.status, read.value.published);
  return metaOk({
    state,
    permalink: state === 'published' ? facebookLink(read.value.permalink_url) : null,
    reason: state === 'failed' ? stopReasonOf(read.value.status) : null,
  });
}

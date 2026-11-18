import 'server-only';

import { z } from 'zod';

import { partsFailure, partsOf, release, type ClipBytes } from '@/lib/publishing/clip-bytes';
import type { XReplySetting } from '@/lib/publishing/options/limits';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { bearer, X_API, X_ID, xCall, xErrorOf } from './api';

/**
 * ── A clip posted to X (ADR-120) ─────────────────────────────────────────────
 *
 * X's chunked media upload and its post (docs.x.com, read 2026-11-18): `POST /2/media/upload/initialize` with the
 * type, the size and `tweet_video` answers the media's id; each part goes to `/2/media/upload/{id}/append` as a form
 * (`segment_index` from 0, `media`, 5 MB or less); `/finalize` answers whether X is still processing it, read with
 * `GET /2/media/upload?command=STATUS` until `succeeded` or `failed`; then `POST /2/tweets` with the words and the
 * media's id. A video runs to 20 minutes for most accounts. The clip is read a part at a time and never held whole;
 * X's API schedules nothing.
 */

const MEDIA_URL = `${X_API}/2/media/upload`;
/** A part's bytes: under X's 5 MB, so one part is never more than X keeps to. */
const PART_BYTES = 4 * 1024 * 1024;
/** How long one part may take: four megabytes at a slow link, never an hour. */
const PART_TIMEOUT_MS = 5 * 60_000;
/** The most parts X numbers (`segment_index` 0 to 999). */
const MAX_PARTS = 1000;

/** The plain sizes the clip is read in: 4 MiB parts and the rest. Exported for its tests. */
export function xPartSizes(length: number): readonly number[] | null {
  if (!Number.isInteger(length) || length <= 0) return null;
  const count = Math.ceil(length / PART_BYTES);
  if (count > MAX_PARTS) return null;
  return Array.from({ length: count }, (_, i) => (i < count - 1 ? PART_BYTES : length - PART_BYTES * (count - 1)));
}

/** Where X stands on an uploaded video: ready to be posted, still processing, or refused (X's reason for the log). */
export type XMediaState = { readonly state: 'ready' } | { readonly state: 'processing' } | { readonly state: 'failed'; readonly reason: string };

const processingInfo = z
  .object({
    state: z.string().max(40),
    error: z.object({ message: z.string().max(2000).optional(), name: z.string().max(200).optional() }).optional(),
  })
  .optional();

/** X's processing, in our three states; no processing at all means the media is ready. */
function stateOf(info: z.infer<typeof processingInfo>): XMediaState {
  if (!info || info.state === 'succeeded') return { state: 'ready' };
  if (info.state === 'failed') return { state: 'failed', reason: oneLine(info.error?.message ?? info.error?.name ?? 'X gave no reason') };
  return { state: 'processing' };
}

const initAnswer = z.object({ data: z.object({ id: z.string().regex(X_ID) }) });
const finalizeAnswer = z.object({ data: z.object({ id: z.string().regex(X_ID), processing_info: processingInfo }) });

/** One part of the clip, sent as a form to the media's append address. */
async function sendPart(url: string, token: string, index: number, part: Uint8Array): Promise<PlatformResult<void>> {
  const form = new FormData();
  form.set('segment_index', String(index));
  form.set('media', new Blob([part], { type: 'application/octet-stream' }), `clip.${index}`);
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: bearer(token), body: form, redirect: 'manual', signal: AbortSignal.timeout(PART_TIMEOUT_MS) });
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  const answer = await platformAnswer(res, z.unknown(), xErrorOf);
  return answer.ok ? platformOk(undefined) : answer;
}

/** The clip's parts sent in order to the media's append address. */
async function sendParts(token: string, mediaId: string, clip: ClipBytes, sizes: readonly number[]): Promise<PlatformResult<void>> {
  const url = `${MEDIA_URL}/${mediaId}/append`;
  const parts = partsOf(clip, sizes);
  let index = 0;
  try {
    for await (const part of parts) {
      const sent = await sendPart(url, token, index, part);
      if (!sent.ok) return sent;
      index += 1;
    }
    return platformOk(undefined);
  } catch (error) {
    return platformFail(partsFailure(error));
  } finally {
    await parts.return(undefined);
  }
}

/** A clip uploaded to X as a video: its media id, and whether X is still processing it. */
export async function uploadXMedia(input: { readonly token: string; readonly clip: ClipBytes }): Promise<PlatformResult<{ readonly mediaId: string; readonly media: XMediaState }>> {
  const sizes = xPartSizes(input.clip.length);
  if (!sizes) {
    await release(input.clip);
    return platformFail({ kind: 'malformed', detail: 'The clip is not one X can take.' });
  }
  const opened = await xCall(
    {
      url: `${MEDIA_URL}/initialize`,
      method: 'POST',
      headers: bearer(input.token),
      json: { media_type: 'video/mp4', total_bytes: input.clip.length, media_category: 'tweet_video' },
    },
    initAnswer,
  );
  if (!opened.ok) {
    await release(input.clip);
    return opened;
  }
  const mediaId = opened.value.data.id;
  const sent = await sendParts(input.token, mediaId, input.clip, sizes);
  if (!sent.ok) return sent;
  const finished = await xCall({ url: `${MEDIA_URL}/${mediaId}/finalize`, method: 'POST', headers: bearer(input.token) }, finalizeAnswer);
  if (!finished.ok) return finished;
  return platformOk({ mediaId, media: stateOf(finished.value.data.processing_info) });
}

const statusAnswer = z.object({ data: z.object({ processing_info: processingInfo }) });

/** Where X stands on processing an uploaded video. */
export async function xMediaState(input: { readonly token: string; readonly mediaId: string }): Promise<PlatformResult<XMediaState>> {
  if (!X_ID.test(input.mediaId)) return platformFail({ kind: 'malformed', detail: 'A media id was not one.' });
  const params = new URLSearchParams({ command: 'STATUS', media_id: input.mediaId });
  const answer = await xCall({ url: `${MEDIA_URL}?${params.toString()}`, method: 'GET', headers: bearer(input.token) }, statusAnswer);
  return answer.ok ? platformOk(stateOf(answer.value.data.processing_info)) : answer;
}

/** What a post says about itself, beyond its words and its video. */
export type XPostFields = {
  readonly text: string;
  readonly replySettings: XReplySetting;
  readonly aiLabel: boolean;
  readonly partnership: boolean;
};

const postAnswer = z.object({ data: z.object({ id: z.string().regex(X_ID) }) });

/** The post, with its words and its processed video; its id. A post is never sent twice: a failed send is not tried again. */
export async function createXPost(input: { readonly token: string; readonly mediaId: string; readonly fields: XPostFields }): Promise<PlatformResult<{ readonly postId: string }>> {
  const { text, replySettings, aiLabel, partnership } = input.fields;
  const answer = await xCall(
    {
      url: `${X_API}/2/tweets`,
      method: 'POST',
      headers: bearer(input.token),
      json: {
        text,
        media: { media_ids: [input.mediaId] },
        // anyone may reply unless a narrower circle was chosen; X takes no word for "everyone"
        ...(replySettings === 'everyone' ? {} : { reply_settings: replySettings }),
        ...(aiLabel ? { made_with_ai: true } : {}),
        ...(partnership ? { paid_partnership: true } : {}),
      },
    },
    postAnswer,
  );
  return answer.ok ? platformOk({ postId: answer.value.data.id }) : answer;
}

/** A post's address: under its account's handle, or X's own form when the handle is not one. */
export function xLink(username: string | null, postId: string): string {
  return username && /^[A-Za-z0-9_]{1,15}$/.test(username) ? `https://x.com/${username}/status/${postId}` : `https://x.com/i/web/status/${postId}`;
}

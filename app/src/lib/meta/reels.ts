import 'server-only';

import { z } from 'zod';

import { oneLine } from '@/lib/text';

import { GRAPH_VERSION, graphAnswer, graphCall, metaFail, metaOk, type MetaAuth, type MetaError, type MetaResult } from './graph';

/**
 * ── A clip as a Reel, on a Facebook Page and on Instagram ────────────────────
 *
 * As Meta's own pages describe it on 2026-11-13 (ADR-108):
 *   · a Page Reel: `video_reels` with `upload_phase=start`, the bytes to `rupload.facebook.com/video-upload`,
 *     then `video_reels` with `upload_phase=finish`; Meta then processes it, and its `status` says when it is up
 *     (its publishing phase done: `publish_status` is only what was asked, BUG-31);
 *   · an Instagram Reel: a container (`media_type=REELS`, `upload_type=resumable`), the bytes to
 *     `rupload.facebook.com/ig-api-upload`, the container's `status_code` read until `FINISHED`, then
 *     `media_publish`.
 * The bytes come from the engine as a stream and go on as one, never held whole; nothing here hands out a URL.
 */

const RUPLOAD_ORIGIN = 'https://rupload.facebook.com';
/** How long one clip's upload may take in all: tens of megabytes at a slow link, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const NUMERIC_ID = /^[0-9]{1,30}$/;

/** A Page Reel is 3 to 90 seconds long (Meta's Reels publishing guide). */
export const PAGE_REEL_SECONDS = { min: 3, max: 90 } as const;
/** An Instagram caption holds 2,200 characters (the Media reference). */
export const INSTAGRAM_CAPTION_MAX = 2200;

/** A clip's bytes as the engine streams them, and their length, which the upload must declare. */
export type ClipBytes = { readonly body: ReadableStream<Uint8Array>; readonly length: number };

type FixedLengthStreamConstructor = new (length: number) => TransformStream<Uint8Array, Uint8Array>;

/** The clip as a body of exactly its length: a Worker sends a stream with a Content-Length only through `FixedLengthStream`. */
function sized(clip: ClipBytes): ReadableStream<Uint8Array> {
  const Fixed = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  return Fixed ? clip.body.pipeThrough(new Fixed(clip.length)) : clip.body;
}

/** A clip that will not be sent is let go, so the engine's read of it ends now and not at its timeout. */
async function release(clip: ClipBytes): Promise<void> {
  await clip.body.cancel().catch(() => undefined);
}

const uploadAnswer = z.object({ success: z.literal(true) });

/** A clip's bytes into Meta's resumable upload, from its first byte, in one request. Exported for its tests. */
export async function uploadClip(
  kind: 'video-upload' | 'ig-api-upload',
  id: string,
  token: string,
  clip: ClipBytes,
): Promise<MetaResult<void>> {
  if (!NUMERIC_ID.test(id)) {
    await release(clip);
    return metaFail({ kind: 'malformed', detail: 'Meta gave an upload id that is not one.' });
  }
  let res: Response;
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: {
        authorization: `OAuth ${token}`,
        offset: '0',
        file_size: String(clip.length),
        'content-type': 'application/octet-stream',
      },
      body: sized(clip),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      duplex: 'half',
    };
    res = await fetch(`${RUPLOAD_ORIGIN}/${kind}/${GRAPH_VERSION}/${id}`, init);
  } catch (error) {
    return metaFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  const answer = await graphAnswer(res, uploadAnswer);
  return answer.ok ? metaOk(undefined) : answer;
}

const startAnswer = z.object({ video_id: z.string().regex(NUMERIC_ID) });
const successAnswer = z.object({ success: z.literal(true) });

/** Published now, or left as a draft on the Page for a person to publish (a first test). */
export type ReelState = 'PUBLISHED' | 'DRAFT';

export type PageReelInput = {
  readonly pageId: string;
  readonly auth: MetaAuth;
  readonly clip: ClipBytes;
  readonly description: string;
  readonly state: ReelState;
};

/** A clip as a Reel on a Page: start, upload, finish. Meta processes it after; `pageReelProgress` says when it is up. */
export async function publishPageReel(input: PageReelInput): Promise<MetaResult<{ videoId: string }>> {
  if (!NUMERIC_ID.test(input.pageId)) {
    await release(input.clip);
    return metaFail({ kind: 'malformed', detail: 'A Page id was not one.' });
  }
  const path = `/${input.pageId}/video_reels`;
  const start = await graphCall({ method: 'POST', path, params: { upload_phase: 'start' }, auth: input.auth }, startAnswer);
  if (!start.ok) {
    await release(input.clip);
    return start;
  }
  const videoId = start.value.video_id;
  const sent = await uploadClip('video-upload', videoId, input.auth.token, input.clip);
  if (!sent.ok) return sent;

  const finish = await graphCall(
    {
      method: 'POST',
      path,
      params: { upload_phase: 'finish', video_id: videoId, video_state: input.state, description: input.description },
      auth: input.auth,
    },
    successAnswer,
  );
  return finish.ok ? metaOk({ videoId }) : finish;
}

const phaseSchema = z
  .object({
    status: z.string().max(40),
    publish_status: z.string().max(40),
    // why Meta stopped a phase, in its own words: for the server's log, never for a page
    error: z
      .object({ message: z.string().transform((text) => oneLine(text)) })
      .partial()
      .nullable(),
  })
  .partial();

const reelStatusAnswer = z.object({
  status: z
    .object({
      video_status: z.string().max(40),
      uploading_phase: phaseSchema,
      processing_phase: phaseSchema,
      publishing_phase: phaseSchema,
    })
    .partial()
    .optional(),
  permalink_url: z.string().max(500).optional(),
});

type ReelStatus = NonNullable<z.infer<typeof reelStatusAnswer>['status']>;
type Phase = z.infer<typeof phaseSchema>;

export type PublishState = 'processing' | 'published' | 'draft' | 'failed';

const FAILED_VIDEO = new Set(['error', 'expired', 'upload_failed']);
/** A phase Meta has finished: its examples write `complete`, its list of values `completed`. */
const DONE = new Set(['complete', 'completed']);

function phasesOf(status: ReelStatus | undefined): readonly (Phase | undefined)[] {
  return [status?.uploading_phase, status?.processing_phase, status?.publishing_phase];
}

/** A phase Meta stopped: its status says so, or it carries an error (Meta's own example leaves it `not_started`). */
function stopped(phase: Phase | undefined): boolean {
  return phase?.status === 'error' || Boolean(phase?.error);
}

/**
 * Where a Page Reel stands, from Meta's `status` object. `publish_status` is what the finish call asked for, not
 * what happened: Meta's own example shows `published` while the file is still arriving (ISSUES BUG-31). A Reel is
 * up only once its publishing phase is done, and then only one asked to go up now (a scheduled one waits for its
 * time). Exported for its tests.
 */
export function reelStateOf(status: ReelStatus | undefined): PublishState {
  const video = status?.video_status;
  const publishing = status?.publishing_phase;
  if ((video && FAILED_VIDEO.has(video)) || phasesOf(status).some(stopped) || publishing?.publish_status === 'error') return 'failed';
  if (publishing?.publish_status === 'draft' && video === 'ready') return 'draft';
  const done = publishing?.status !== undefined && DONE.has(publishing.status);
  return done && (publishing?.publish_status ?? 'published') === 'published' ? 'published' : 'processing';
}

/** Meta's own words for why a Page Reel stopped, from the first phase that has them. */
function reasonOf(status: ReelStatus | undefined): string | null {
  return phasesOf(status).find((phase) => phase?.error?.message)?.error?.message ?? null;
}

/** A Facebook link as an absolute https address on facebook.com: Meta often answers with a path. Exported for its tests. */
export function facebookLink(permalink: string | undefined): string | null {
  if (!permalink) return null;
  const absolute = permalink.startsWith('/') ? `https://www.facebook.com${permalink}` : permalink;
  try {
    const url = new URL(absolute);
    return url.protocol === 'https:' && (url.hostname === 'facebook.com' || url.hostname.endsWith('.facebook.com')) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Where a Page Reel is; its link once it is up; and, once it has failed, Meta's own words for why (for the server's log). */
export type Progress = { readonly state: PublishState; readonly permalink: string | null; readonly reason: string | null };

/** Where a Page Reel is, its link once it is up, and why Meta stopped it if it did. */
export async function pageReelProgress(videoId: string, auth: MetaAuth): Promise<MetaResult<Progress>> {
  if (!NUMERIC_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${videoId}`, params: { fields: 'status,permalink_url' }, auth }, reelStatusAnswer);
  if (!read.ok) return read;
  const state = reelStateOf(read.value.status);
  return metaOk({
    state,
    permalink: state === 'published' ? facebookLink(read.value.permalink_url) : null,
    reason: state === 'failed' ? reasonOf(read.value.status) : null,
  });
}

const containerAnswer = z.object({ id: z.string().regex(NUMERIC_ID) });

export type InstagramReelInput = {
  readonly instagramId: string;
  readonly auth: MetaAuth;
  readonly clip: ClipBytes;
  /** The same clip opened again, for a second send when Meta refuses the file (ISSUES BUG-32). */
  readonly reopen: () => Promise<ClipBytes | null>;
  readonly caption: string;
};

/**
 * The container Meta made, every refusal of its file in order, and whether a send was taken. A container whose file
 * was refused is kept: its own status then says whether Meta has the file after all (`FINISHED`) or why not (`ERROR`).
 */
export type InstagramStart = { readonly containerId: string; readonly refused: readonly MetaError[]; readonly delivered: boolean };

/**
 * A clip into an Instagram Reel container, shown in the feed as well as the Reels tab. Publishing it follows once Meta
 * has processed it. When Meta refuses the file itself (a `rejected` upload, such as `ProcessingFailedError`, BUG-32), the
 * clip is sent once more to the same container: developers report Meta's ingest taking the same file on a second send.
 * Any other refusal (an expired token, a permission, a limit, an unreachable Meta) ends it.
 */
export async function startInstagramReel(input: InstagramReelInput): Promise<MetaResult<InstagramStart>> {
  if (!NUMERIC_ID.test(input.instagramId)) {
    await release(input.clip);
    return metaFail({ kind: 'malformed', detail: 'An Instagram id was not one.' });
  }
  const created = await graphCall(
    {
      method: 'POST',
      path: `/${input.instagramId}/media`,
      params: { media_type: 'REELS', upload_type: 'resumable', caption: input.caption, share_to_feed: 'true' },
      auth: input.auth,
    },
    containerAnswer,
  );
  if (!created.ok) {
    await release(input.clip);
    return created;
  }
  const containerId = created.value.id;
  const first = await uploadClip('ig-api-upload', containerId, input.auth.token, input.clip);
  if (first.ok) return metaOk({ containerId, refused: [], delivered: true });
  if (first.error.kind !== 'rejected') return metaFail(first.error);
  const again = await input.reopen();
  if (!again) return metaOk({ containerId, refused: [first.error], delivered: false });
  const second = await uploadClip('ig-api-upload', containerId, input.auth.token, again);
  return metaOk({ containerId, refused: second.ok ? [first.error] : [first.error, second.error], delivered: second.ok });
}

const CONTAINER_CODES = ['IN_PROGRESS', 'FINISHED', 'ERROR', 'EXPIRED', 'PUBLISHED'] as const;
export type ContainerCode = (typeof CONTAINER_CODES)[number];

const containerStatusAnswer = z.object({
  status_code: z.enum(CONTAINER_CODES).optional(),
  status: z.string().max(400).optional(),
});

/** Where an Instagram container stands: `FINISHED` is ready to publish. Meta asks for this once a minute, for no more than five. */
export async function instagramContainerStatus(
  containerId: string,
  auth: MetaAuth,
): Promise<MetaResult<{ code: ContainerCode; detail: string | null }>> {
  if (!NUMERIC_ID.test(containerId)) return metaFail({ kind: 'malformed', detail: 'A container id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${containerId}`, params: { fields: 'status_code,status' }, auth }, containerStatusAnswer);
  if (!read.ok) return read;
  return metaOk({ code: read.value.status_code ?? 'IN_PROGRESS', detail: read.value.status ? oneLine(read.value.status) : null });
}

const mediaAnswer = z.object({ id: z.string().regex(NUMERIC_ID) });

/** A processed container, published on the account. */
export async function publishInstagramContainer(
  instagramId: string,
  containerId: string,
  auth: MetaAuth,
): Promise<MetaResult<{ mediaId: string }>> {
  if (!NUMERIC_ID.test(instagramId) || !NUMERIC_ID.test(containerId)) return metaFail({ kind: 'malformed', detail: 'An Instagram id was not one.' });
  const published = await graphCall(
    { method: 'POST', path: `/${instagramId}/media_publish`, params: { creation_id: containerId }, auth },
    mediaAnswer,
  );
  return published.ok ? metaOk({ mediaId: published.value.id }) : published;
}

const permalinkAnswer = z.object({ permalink: z.string().max(500).optional() });

/** An Instagram link as an absolute https address on instagram.com, or nothing. Exported for its tests. */
export function instagramLink(permalink: string | undefined): string | null {
  if (!permalink) return null;
  try {
    const url = new URL(permalink);
    return url.protocol === 'https:' && (url.hostname === 'instagram.com' || url.hostname.endsWith('.instagram.com')) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** A published Instagram media's link. */
export async function instagramPermalink(mediaId: string, auth: MetaAuth): Promise<MetaResult<string | null>> {
  if (!NUMERIC_ID.test(mediaId)) return metaFail({ kind: 'malformed', detail: 'A media id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${mediaId}`, params: { fields: 'permalink' }, auth }, permalinkAnswer);
  return read.ok ? metaOk(instagramLink(read.value.permalink)) : read;
}

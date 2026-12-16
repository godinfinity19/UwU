import 'server-only';

import { z } from 'zod';

import { release, sendResumable, sized, type ClipBytes, type StretchAnswer } from '@/lib/publishing/clip-bytes';
import { oneLine } from '@/lib/text';

import { GRAPH_ID, GRAPH_VERSION, graphAnswer, graphCall, metaFail, metaOk, type MetaAuth, type MetaError, type MetaResult } from './graph';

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
 * The bytes come from the engine as a stream and go on as one, never held whole, in one request when they fit in one
 * and in stretches when they do not (BUG-61); nothing here hands out a URL.
 */

const RUPLOAD_ORIGIN = 'https://rupload.facebook.com';
/** How long one request of a clip's upload may take: up to 95 MiB at a slow link, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

/** An Instagram caption holds 2,200 characters (the Media reference). */
export const INSTAGRAM_CAPTION_MAX = 2200;


const uploadAnswer = z.object({ success: z.literal(true) });

/** Meta's two doors of its resumable upload: a Facebook video's, and an Instagram container's. */
export type UploadDoor = 'video-upload' | 'ig-api-upload';

/** A count of bytes as Meta writes one: a number, or a number in a string. */
const byteCount = z.union([z.number().int().nonnegative(), z.string().regex(/^[0-9]{1,15}$/).transform(Number)]);
/** An Instagram container's upload, as its page reads it back: `bytes_transferred`, with two r's. */
const containerUpload = z.object({ video_status: z.object({ uploading_phase: z.object({ bytes_transferred: byteCount }) }) });
/** A Facebook video's upload, as its page reads it back: `bytes_transfered`, with one. */
const videoUpload = z.object({ status: z.object({ uploading_phase: z.object({ bytes_transfered: byteCount }) }) });

/** How many of a clip's bytes Meta holds, read on the Graph API as each door's page names the count. */
const KEPT_AT_META: Record<UploadDoor, (id: string, auth: MetaAuth) => Promise<MetaResult<number>>> = {
  'ig-api-upload': async (id, auth) => {
    const read = await graphCall({ method: 'GET', path: `/${id}`, params: { fields: 'video_status' }, auth }, containerUpload);
    return read.ok ? metaOk(read.value.video_status.uploading_phase.bytes_transferred) : read;
  },
  'video-upload': async (id, auth) => {
    const read = await graphCall({ method: 'GET', path: `/${id}`, params: { fields: 'status' }, auth }, videoUpload);
    return read.ok ? metaOk(read.value.status.uploading_phase.bytes_transfered) : read;
  },
};

/** Refusals of a stretch that may be about its length alone (Meta's `PartialRequestError`), after which Meta is asked what it holds. */
const LENGTH_REFUSALS: ReadonlySet<MetaError['kind']> = new Set(['rejected', 'malformed']);

/**
 * One stretch into Meta's resumable upload, its first byte named in `offset` and the clip's size in `file_size`. Meta's
 * pages describe an upload resumed from the bytes Meta holds and do not say how it answers a stretch short of the
 * file, so after one Meta is asked what it holds, and its refusal stands unless it holds the stretch after all.
 */
async function postStretch(door: UploadDoor, id: string, auth: MetaAuth, total: number, stretch: ClipBytes, from: number): Promise<StretchAnswer<void>> {
  let res: Response;
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: { authorization: `OAuth ${auth.token}`, offset: String(from), file_size: String(total), 'content-type': 'application/octet-stream' },
      body: sized(stretch),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      duplex: 'half',
    };
    res = await fetch(`${RUPLOAD_ORIGIN}/${door}/${GRAPH_VERSION}/${id}`, init);
  } catch (error) {
    return { kind: 'failed', error: { kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' } };
  }
  const answer = await graphAnswer(res, uploadAnswer);
  const end = from + stretch.length;
  if (end === total) return answer.ok ? { kind: 'done', value: undefined } : { kind: 'failed', error: answer.error };
  if (!answer.ok && !LENGTH_REFUSALS.has(answer.error.kind)) return { kind: 'failed', error: answer.error };
  const kept = await KEPT_AT_META[door](id, auth);
  if (!answer.ok && !(kept.ok && kept.value === end)) return { kind: 'failed', error: answer.error };
  return kept.ok ? { kind: 'kept', kept: kept.value } : { kind: 'failed', error: kept.error };
}

/**
 * A clip's bytes into Meta's resumable upload: in one request when they fit in one, as Meta's pages show it, and in
 * stretches otherwise (`sendResumable`, BUG-61). Exported for its tests.
 */
export async function uploadClip(door: UploadDoor, id: string, auth: MetaAuth, clip: ClipBytes): Promise<MetaResult<void>> {
  if (!GRAPH_ID.test(id)) {
    await release(clip);
    return metaFail({ kind: 'malformed', detail: 'Meta gave an upload id that is not one.' });
  }
  return sendResumable(clip, (stretch, from) => postStretch(door, id, auth, clip.length, stretch, from));
}

const startAnswer = z.object({ video_id: z.string().regex(GRAPH_ID) });
const successAnswer = z.object({ success: z.literal(true) });

/** Published now, left as a draft on the Page for a person to publish, or held by Meta until its time. */
export type ReelState = 'PUBLISHED' | 'DRAFT' | 'SCHEDULED';

/** Who a Reel is kept to: the countries it is shown in (none for every country) and the youngest age it is shown to. */
export type ReelAudience = { readonly countries: readonly string[]; readonly minAge: number | null };

export type PageReelInput = {
  readonly pageId: string;
  readonly auth: MetaAuth;
  readonly clip: ClipBytes;
  readonly description: string;
  readonly state: ReelState;
  readonly title?: string;
  /** when the state is SCHEDULED: when Meta publishes it, in milliseconds since the epoch */
  readonly scheduledAt?: number;
  readonly audience?: ReelAudience;
  /** the Reel says it was made or edited with AI (`is_ai_generated`) */
  readonly aiLabel?: boolean;
};

/**
 * Who a Reel is kept to, as `targeting` takes it, or null when it is kept to nobody in particular. Countries go in
 * `geo_locations`; the age is `age_min`, one of Meta's own steps (13, 15, 18, 21, 25). Exported for its tests.
 */
export function reelTargeting(audience: ReelAudience | undefined): string | null {
  if (!audience) return null;
  const targeting: { geo_locations?: { countries: readonly string[] }; age_min?: number } = {};
  if (audience.countries.length > 0) targeting.geo_locations = { countries: audience.countries };
  if (audience.minAge !== null) targeting.age_min = audience.minAge;
  return Object.keys(targeting).length > 0 ? JSON.stringify(targeting) : null;
}

/**
 * The finish call's form, as the Reels publishing guide and the Page Video Reels reference name its fields: the
 * state, the words, and what the person chose; a scheduled time in whole seconds, as Meta takes it. Exported for
 * its tests.
 */
export function pageReelFinishParams(videoId: string, input: Omit<PageReelInput, 'pageId' | 'auth' | 'clip'>): Record<string, string> {
  const params: Record<string, string> = { upload_phase: 'finish', video_id: videoId, video_state: input.state, description: input.description };
  if (input.title) params.title = input.title;
  if (input.state === 'SCHEDULED' && input.scheduledAt !== undefined) params.scheduled_publish_time = String(Math.floor(input.scheduledAt / 1000));
  const targeting = reelTargeting(input.audience);
  if (targeting) params.targeting = targeting;
  if (input.aiLabel) params.is_ai_generated = 'true';
  return params;
}

/**
 * A clip through one of a Page's three-step video doors, `video_reels` or `video_stories` (`stories.ts`): start, the
 * bytes to `rupload.facebook.com/video-upload`, then finish with `finishParams`. A clip that will not be sent is let go.
 */
export async function throughPageDoor<T>(
  input: { readonly pageId: string; readonly auth: MetaAuth; readonly clip: ClipBytes },
  edge: 'video_reels' | 'video_stories',
  finishParams: (videoId: string) => Record<string, string>,
  finishAnswer: z.ZodType<T>,
): Promise<MetaResult<{ videoId: string; finished: T }>> {
  if (!GRAPH_ID.test(input.pageId)) {
    await release(input.clip);
    return metaFail({ kind: 'malformed', detail: 'A Page id was not one.' });
  }
  const path = `/${input.pageId}/${edge}`;
  const start = await graphCall({ method: 'POST', path, params: { upload_phase: 'start' }, auth: input.auth }, startAnswer);
  if (!start.ok) {
    await release(input.clip);
    return start;
  }
  const videoId = start.value.video_id;
  const sent = await uploadClip('video-upload', videoId, input.auth, input.clip);
  if (!sent.ok) return sent;
  const finish = await graphCall({ method: 'POST', path, params: finishParams(videoId), auth: input.auth }, finishAnswer);
  return finish.ok ? metaOk({ videoId, finished: finish.value }) : finish;
}

/** A clip as a Reel on a Page: start, upload, finish. Meta processes it after; `pageReelProgress` says when it is up. */
export async function publishPageReel(input: PageReelInput): Promise<MetaResult<{ videoId: string }>> {
  const done = await throughPageDoor(input, 'video_reels', (videoId) => pageReelFinishParams(videoId, input), successAnswer);
  return done.ok ? metaOk({ videoId: done.value.videoId }) : done;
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

/** A video's `status` and link as Meta reads them back: a Reel's, and a Page video's (`page-videos.ts`). */
export const reelStatusAnswer = z.object({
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

/** Meta's `status` object of a video. */
export type ReelStatus = NonNullable<z.infer<typeof reelStatusAnswer>['status']>;
type Phase = z.infer<typeof phaseSchema>;

export type PublishState = 'processing' | 'scheduled' | 'published' | 'draft' | 'failed';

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

/** Whether Meta stopped a video: its status says it failed, a phase stopped, or its publishing did. A Reel's or a Page video's. */
export function stoppedAtMeta(status: ReelStatus | undefined): boolean {
  const video = status?.video_status;
  return Boolean(video && FAILED_VIDEO.has(video)) || phasesOf(status).some(stopped) || status?.publishing_phase?.publish_status === 'error';
}

/**
 * Where a Page Reel stands, from Meta's `status` object. `publish_status` is what the finish call asked for, not
 * what happened: Meta's own example shows `published` while the file is still arriving (ISSUES BUG-31). A Reel is
 * up only once its publishing phase is done, and then only one asked to go up now; a scheduled one is held by Meta
 * until its time, and says `scheduled` until then (ADR-117). Exported for its tests.
 */
export function reelStateOf(status: ReelStatus | undefined): PublishState {
  const video = status?.video_status;
  const publishing = status?.publishing_phase;
  if (stoppedAtMeta(status)) return 'failed';
  if (publishing?.publish_status === 'draft' && video === 'ready') return 'draft';
  if (publishing?.publish_status === 'scheduled') return 'scheduled';
  const done = publishing?.status !== undefined && DONE.has(publishing.status);
  return done && (publishing?.publish_status ?? 'published') === 'published' ? 'published' : 'processing';
}

/** Meta's own words for why a video stopped, from the first phase that has them: a Reel's or a Page video's. */
export function stopReasonOf(status: ReelStatus | undefined): string | null {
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
  if (!GRAPH_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${videoId}`, params: { fields: 'status,permalink_url' }, auth }, reelStatusAnswer);
  if (!read.ok) return read;
  const state = reelStateOf(read.value.status);
  return metaOk({
    state,
    permalink: state === 'published' ? facebookLink(read.value.permalink_url) : null,
    reason: state === 'failed' ? stopReasonOf(read.value.status) : null,
  });
}

/** A Reel a Page holds, taken down: how a scheduled Reel is called off before its time (ADR-117). */
export async function deleteReel(videoId: string, auth: MetaAuth): Promise<MetaResult<void>> {
  if (!GRAPH_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const deleted = await graphCall({ method: 'DELETE', path: `/${videoId}`, auth }, successAnswer);
  return deleted.ok ? metaOk(undefined) : deleted;
}

const permalinkUrlAnswer = z.object({ permalink_url: z.string().max(500).optional() });

/** A published Reel's link on Facebook: the winner of an A/B test once Meta has published it. */
export async function reelPermalink(videoId: string, auth: MetaAuth): Promise<MetaResult<string | null>> {
  if (!GRAPH_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${videoId}`, params: { fields: 'permalink_url' }, auth }, permalinkUrlAnswer);
  return read.ok ? metaOk(facebookLink(read.value.permalink_url)) : read;
}

const containerAnswer = z.object({ id: z.string().regex(GRAPH_ID) });

/** How a trial Reel graduates to everyone: by the person in Instagram's app, or by itself when it does well. */
const GRADUATION = { manual: 'MANUAL', performance: 'SS_PERFORMANCE' } as const;

/** What a person chose for an Instagram Reel beyond its caption (the IG User Media reference, v27.0). */
export type InstagramReelFields = {
  /** shown in the feed as well as the Reels tab; a trial Reel is shown to people who do not follow the account */
  readonly shareToFeed?: boolean;
  readonly collaborators?: readonly string[];
  readonly peopleTags?: readonly string[];
  /** the frame of the clip the cover is, in milliseconds */
  readonly coverAtMs?: number | null;
  /**
   * a JPEG Meta fetches as the cover while it processes the Reel (`cover_url`, ADR-151); it wins over a frame, so a
   * frame is not sent beside it
   */
  readonly coverUrl?: string | null;
  readonly audioName?: string;
  readonly trial?: 'off' | 'manual' | 'performance';
  readonly aiLabel?: boolean;
};

export type InstagramReelInput = InstagramReelFields & {
  readonly instagramId: string;
  readonly auth: MetaAuth;
  readonly clip: ClipBytes;
  /** The same clip opened again, for a second send when Meta refuses the file (ISSUES BUG-32). */
  readonly reopen: () => Promise<ClipBytes | null>;
  readonly caption: string;
};

/**
 * The container's form, as the IG User Media reference names its fields: a list goes as JSON, a person tagged as
 * `{ username }`. A trial Reel carries its graduation and not `share_to_feed`, since it is shown to non-followers
 * first. Exported for its tests.
 */
export function instagramContainerParams(caption: string, fields: InstagramReelFields): Record<string, string> {
  const params: Record<string, string> = { media_type: 'REELS', upload_type: 'resumable', caption };
  const trial = fields.trial ?? 'off';
  if (trial === 'off') params.share_to_feed = String(fields.shareToFeed ?? true);
  else params.trial_params = JSON.stringify({ graduation_strategy: GRADUATION[trial] });
  if (fields.collaborators?.length) params.collaborators = JSON.stringify(fields.collaborators);
  if (fields.peopleTags?.length) params.user_tags = JSON.stringify(fields.peopleTags.map((username) => ({ username })));
  if (fields.coverUrl) params.cover_url = fields.coverUrl;
  else if (fields.coverAtMs !== undefined && fields.coverAtMs !== null) params.thumb_offset = String(fields.coverAtMs);
  if (fields.audioName) params.audio_name = fields.audioName;
  if (fields.aiLabel) params.is_ai_generated = 'true';
  return params;
}

/**
 * The container Meta made, every refusal of its file in order, and whether a send was taken. A container whose file
 * was refused is kept: its own status then says whether Meta has the file after all (`FINISHED`) or why not (`ERROR`).
 */
export type InstagramStart = { readonly containerId: string; readonly refused: readonly MetaError[]; readonly delivered: boolean };

/** A clip into an Instagram Reel container, shown in the feed as well as the Reels tab (`startInstagramContainer`). */
export async function startInstagramReel(input: InstagramReelInput): Promise<MetaResult<InstagramStart>> {
  return startInstagramContainer(input, instagramContainerParams(input.caption, input));
}

/**
 * A clip into a new Instagram container made with `params` (a Reel's, or a story's in `stories.ts`). Publishing it
 * follows once Meta has processed it. When Meta refuses the file itself (a `rejected` upload, such as
 * `ProcessingFailedError`, BUG-32), the clip is sent once more to the same container: developers report Meta's ingest
 * taking the same file on a second send. Any other refusal (an expired token, a permission, a limit, an unreachable
 * Meta) ends it.
 */
export async function startInstagramContainer(
  input: { readonly instagramId: string; readonly auth: MetaAuth; readonly clip: ClipBytes; readonly reopen: () => Promise<ClipBytes | null> },
  params: Record<string, string>,
): Promise<MetaResult<InstagramStart>> {
  if (!GRAPH_ID.test(input.instagramId)) {
    await release(input.clip);
    return metaFail({ kind: 'malformed', detail: 'An Instagram id was not one.' });
  }
  const created = await graphCall({ method: 'POST', path: `/${input.instagramId}/media`, params, auth: input.auth }, containerAnswer);
  if (!created.ok) {
    await release(input.clip);
    return created;
  }
  const containerId = created.value.id;
  const first = await uploadClip('ig-api-upload', containerId, input.auth, input.clip);
  if (first.ok) return metaOk({ containerId, refused: [], delivered: true });
  if (first.error.kind !== 'rejected') return metaFail(first.error);
  const again = await input.reopen();
  if (!again) return metaOk({ containerId, refused: [first.error], delivered: false });
  const second = await uploadClip('ig-api-upload', containerId, input.auth, again);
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
  if (!GRAPH_ID.test(containerId)) return metaFail({ kind: 'malformed', detail: 'A container id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${containerId}`, params: { fields: 'status_code,status' }, auth }, containerStatusAnswer);
  if (!read.ok) return read;
  return metaOk({ code: read.value.status_code ?? 'IN_PROGRESS', detail: read.value.status ? oneLine(read.value.status) : null });
}

const mediaAnswer = z.object({ id: z.string().regex(GRAPH_ID) });

/** A processed container, published on the account. */
export async function publishInstagramContainer(
  instagramId: string,
  containerId: string,
  auth: MetaAuth,
): Promise<MetaResult<{ mediaId: string }>> {
  if (!GRAPH_ID.test(instagramId) || !GRAPH_ID.test(containerId)) return metaFail({ kind: 'malformed', detail: 'An Instagram id was not one.' });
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
  if (!GRAPH_ID.test(mediaId)) return metaFail({ kind: 'malformed', detail: 'A media id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${mediaId}`, params: { fields: 'permalink' }, auth }, permalinkAnswer);
  return read.ok ? metaOk(instagramLink(read.value.permalink)) : read;
}

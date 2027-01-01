import 'server-only';

import { z } from 'zod';

import { oneLine } from '@/lib/text';

import { GRAPH_ID, graphCall, metaFail, metaOk, type MetaAuth, type MetaError, type MetaResult } from './graph';
import { releaseSource, sourceAgain, uploadClip, type MetaSource } from './rupload';

/**
 * ── A clip as a Reel, on a Facebook Page and on Instagram ────────────────────
 *
 * As Meta's own pages describe it on 2026-11-13 (ADR-108):
 *   · a Page Reel: `video_reels` with `upload_phase=start`, the clip to `rupload.facebook.com/video-upload`,
 *     then `video_reels` with `upload_phase=finish`; Meta then processes it, and its `status` says when it is up
 *     (its publishing phase done: `publish_status` is only what was asked, BUG-31);
 *   · an Instagram Reel: a container (`media_type=REELS`) with `upload_type=resumable` and the clip's bytes to
 *     `rupload.facebook.com/ig-api-upload`, or with the clip's address in `video_url` for a clip Meta fetches
 *     itself (ADR-172); the container's `status_code` read until `FINISHED`, then `media_publish`.
 * Bytes go through Meta's resumable upload (`rupload.ts`); a Page Reel's address goes there as `file_url`.
 */

const startAnswer = z.object({ video_id: z.string().regex(GRAPH_ID) });
const successAnswer = z.object({ success: z.literal(true) });

/** Published now, left as a draft on the Page for a person to publish, or held by Meta until its time. */
export type ReelState = 'PUBLISHED' | 'DRAFT' | 'SCHEDULED';

/** Who a Reel is kept to: the countries it is shown in (none for every country) and the youngest age it is shown to. */
export type ReelAudience = { readonly countries: readonly string[]; readonly minAge: number | null };

/** A clip for one of a Page's video doors, as Meta's upload takes it: its bytes, or an address Meta fetches it from. */
export type PageDoorClip = { readonly pageId: string; readonly auth: MetaAuth; readonly source: MetaSource };

export type PageReelInput = PageDoorClip & {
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
export function pageReelFinishParams(videoId: string, input: Omit<PageReelInput, keyof PageDoorClip>): Record<string, string> {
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
 * clip to `rupload.facebook.com/video-upload`, then finish with `finishParams`. A clip that will not be sent is let go.
 */
export async function throughPageDoor<T>(
  input: PageDoorClip,
  edge: 'video_reels' | 'video_stories',
  finishParams: (videoId: string) => Record<string, string>,
  finishAnswer: z.ZodType<T>,
): Promise<MetaResult<{ videoId: string; finished: T }>> {
  if (!GRAPH_ID.test(input.pageId)) {
    await releaseSource(input.source);
    return metaFail({ kind: 'malformed', detail: 'A Page id was not one.' });
  }
  const path = `/${input.pageId}/${edge}`;
  const start = await graphCall({ method: 'POST', path, params: { upload_phase: 'start' }, auth: input.auth }, startAnswer);
  if (!start.ok) {
    await releaseSource(input.source);
    return start;
  }
  const videoId = start.value.video_id;
  const sent = await uploadClip('video-upload', videoId, input.auth, input.source);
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
  /** The clip as Meta's upload takes it; sent once more, in a new container, when Meta refuses the file (ISSUES BUG-32). */
  readonly source: MetaSource;
  readonly caption: string;
};

/**
 * The container's form, as the IG User Media reference names its fields: a list goes as JSON, a person tagged as
 * `{ username }`. A trial Reel carries its graduation and not `share_to_feed`, since it is shown to non-followers
 * first. Exported for its tests.
 */
export function instagramContainerParams(caption: string, fields: InstagramReelFields): Record<string, string> {
  const params: Record<string, string> = { media_type: 'REELS', caption };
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

/** A file Meta refused, and the container it was sent to: the clip's second send goes to a container of its own. */
export type RefusedFile = { readonly containerId: string; readonly error: MetaError };

/**
 * What came of sending a clip to Instagram: the container to follow, every refusal of its file in order, and whether
 * Meta took it in the end. With nothing delivered, whoever asked decides from the last refusal what the person reads
 * (`publishing/channels/instagram.ts`, `settleSent`).
 */
export type InstagramStart = { readonly containerId: string; readonly refused: readonly RefusedFile[]; readonly delivered: boolean };

/** A clip into an Instagram Reel container, shown in the feed as well as the Reels tab (`startInstagramContainer`). */
export async function startInstagramReel(input: InstagramReelInput): Promise<MetaResult<InstagramStart>> {
  return startInstagramContainer(input, instagramContainerParams(input.caption, input));
}

/**
 * The container's form for how its clip goes: a resumable upload for bytes we send, or, for a clip Meta fetches itself,
 * its address in `video_url`, as Meta's Content Publishing page makes a container ("We will cURL your image using the
 * passed in URL"). Handed to the resumable upload instead, a fetched clip was taken inside the upload request and
 * refused (`ProcessingFailedError`, 2026-12-18, ADR-172); from `video_url` Meta fetches and processes it in the
 * background, and the container's status says when it is ready. Exported for its tests.
 */
export function containerForm(params: Record<string, string>, source: MetaSource): Record<string, string> {
  return source.kind === 'address' ? { ...params, video_url: source.url } : { ...params, upload_type: 'resumable' };
}

/** Where an Instagram container goes: the account, the right to post on it, and the clip. */
type ContainerInput = { readonly instagramId: string; readonly auth: MetaAuth; readonly source: MetaSource };

/** One container made for a clip, and why Meta would not take the file sent to it; null once it has it. */
type Filled = { readonly containerId: string; readonly refusal: MetaError | null };

/**
 * Makes one Instagram container and puts the clip in it. A clip Meta fetches itself is in the container from its
 * making (`containerForm`): nothing is uploaded, and the container's status decides.
 */
async function fillNewContainer({ instagramId, auth, source }: ContainerInput, params: Record<string, string>): Promise<MetaResult<Filled>> {
  const created = await graphCall({ method: 'POST', path: `/${instagramId}/media`, params: containerForm(params, source), auth }, containerAnswer);
  if (!created.ok) {
    await releaseSource(source);
    return created;
  }
  const containerId = created.value.id;
  if (source.kind === 'address') return metaOk({ containerId, refusal: null });
  const sent = await uploadClip('ig-api-upload', containerId, auth, source);
  return metaOk({ containerId, refusal: sent.ok ? null : sent.error });
}

/**
 * Sends a clip to Instagram as a Reel or, from `stories.ts`, a story; `params` says which. Publishing it follows once
 * Meta has processed it. When Meta refuses the file we send (`ProcessingFailedError`, BUG-32), the clip goes once more,
 * in a new container as Meta's error page asks, and as an address Meta fetches it from (`sourceAgain`). Any other
 * refusal (an expired token, a permission, a limit, an unreachable Meta) ends it.
 */
export async function startInstagramContainer(input: ContainerInput, params: Record<string, string>): Promise<MetaResult<InstagramStart>> {
  if (!GRAPH_ID.test(input.instagramId)) {
    await releaseSource(input.source);
    return metaFail({ kind: 'malformed', detail: 'An Instagram id was not one.' });
  }
  const first = await fillNewContainer(input, params);
  if (!first.ok) return first;
  const { containerId, refusal } = first.value;
  if (!refusal) return metaOk({ containerId, refused: [], delivered: true });
  if (refusal.kind !== 'rejected') return metaFail(refusal);
  return sendAgain(input, params, { containerId, error: refusal });
}

/** The clip's second and last send, after `first`. When it cannot be made, the first refusal stands and says why. */
async function sendAgain(input: ContainerInput, params: Record<string, string>, first: RefusedFile): Promise<MetaResult<InstagramStart>> {
  const clip = await sourceAgain(input.source);
  if (!clip) return metaOk({ containerId: first.containerId, refused: [first], delivered: false });
  const second = await fillNewContainer({ ...input, source: clip }, params);
  if (!second.ok) {
    const error = { ...first.error, detail: `${first.error.detail}; no new container: ${second.error.detail}` };
    return metaOk({ containerId: first.containerId, refused: [{ ...first, error }], delivered: false });
  }
  const { containerId, refusal } = second.value;
  const refused = refusal ? [first, { containerId, error: refusal }] : [first];
  return metaOk({ containerId, refused, delivered: !refusal });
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

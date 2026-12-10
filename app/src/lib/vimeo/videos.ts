import 'server-only';

import { z } from 'zod';

import { fromOffset, release, sized, type ClipBytes } from '@/lib/publishing/clip-bytes';
import { VIMEO_PRIVACY, type VimeoComments, type VimeoLicense, type VimeoPrivacy } from '@/lib/publishing/options/limits';
import { platformFail, platformOk, type PlatformError, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { VIMEO_ACCEPT, VIMEO_API, VIMEO_ID, vimeoCall, vimeoErrorOf } from './api';

/**
 * ── A clip on Vimeo (ADR-136) ────────────────────────────────────────────────
 *
 * Vimeo's upload guide and API reference (developer.vimeo.com, read 2026-11-25):
 *   · the account's room first, in one read of `/me`: its `upload_quota` (its space, its period's and its lifetime's,
 *     each in bytes or in videos, null for no limit) and its plan (`membership.type`), since Unlisted is "Available with
 *     paid plans" (Vimeo's help page on privacy settings); read before anything is opened or created, so a clip Vimeo
 *     would refuse is never sent;
 *   · the video created with what was chosen by `POST /me/videos` with `upload.approach` `tus` and the clip's size: a
 *     placeholder that stays on the account even if no file follows, so it is created only once the clip is open;
 *   · its bytes sent by tus to the `upload.upload_link` Vimeo hands back, which must be one of its own addresses and
 *     takes no token: `PATCH` from an offset, Vimeo answering the offset it reached; short of the whole clip, `HEAD`
 *     says where Vimeo stopped and the rest is sent from there (409 means the offset sent was not Vimeo's);
 *   · where the video stands: its `status` (`available`, being uploaded or transcoded, an error, a quota exceeded).
 * Nothing here deletes a video: the sign-in asks for no `delete` scope. The token travels in a header, never in an
 * address, and nothing here logs an address, a token or a body.
 */

/** How long one send of a clip's bytes may take: tens of megabytes at a slow link, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const HEAD_TIMEOUT_MS = 15_000;
/** How many times a clip's bytes are sent before the upload is given up: the first time, and two resumes. */
const SEND_ATTEMPTS = 3;
const TUS_VERSION = '1.0.0';

const quotaPart = z
  .object({ free: z.number().min(0).nullable().optional(), unit: z.string().max(40).nullable().optional() })
  .nullable()
  .optional();
const roomAnswer = z.object({
  upload_quota: z.object({ space: quotaPart, periodic: quotaPart, lifetime: quotaPart }),
  membership: z
    .object({ type: z.string().max(40).nullable().optional() })
    .nullable()
    .optional(),
});

/** One of an account's upload limits: what is left of it (null for no limit, or one Vimeo did not say), and in what. */
export type QuotaPart = { readonly free: number | null; readonly unit: string | null };
export type VimeoQuota = { readonly space: QuotaPart; readonly periodic: QuotaPart; readonly lifetime: QuotaPart };
/** What an account can take now: the room in its quota, and the privacy views its plan lets a video have. */
export type VimeoRoom = { readonly quota: VimeoQuota; readonly views: readonly VimeoPrivacy[] };

const partOf = (part: z.infer<typeof quotaPart>): QuotaPart => ({ free: part?.free ?? null, unit: part?.unit ?? null });

/** The plans (`membership.type`) whose videos cannot be unlisted; `basic` was the free plan's name before `free`. */
const FREE_PLANS: ReadonlySet<string> = new Set(['free', 'basic']);

/** The privacy views a video may have on an account of `plan`; one whose plan Vimeo did not name is offered them all. */
export function viewsOfPlan(plan: string | null): readonly VimeoPrivacy[] {
  return plan !== null && FREE_PLANS.has(plan) ? VIMEO_PRIVACY.filter((view) => view !== 'unlisted') : VIMEO_PRIVACY;
}

/** The account's room as Vimeo counts it now, its quota and its plan in one call. */
export async function readVimeoRoom(token: string): Promise<PlatformResult<VimeoRoom>> {
  const answer = await vimeoCall(token, { url: `${VIMEO_API}/me?fields=upload_quota,membership.type`, method: 'GET' }, roomAnswer);
  if (!answer.ok) return answer;
  const { space, periodic, lifetime } = answer.value.upload_quota;
  return platformOk({
    quota: { space: partOf(space), periodic: partOf(periodic), lifetime: partOf(lifetime) },
    views: viewsOfPlan(answer.value.membership?.type ?? null),
  });
}

/** Whether a limit has room for one more clip of `bytes`: one more video where it counts videos, its bytes otherwise. */
const roomFor = (part: QuotaPart, bytes: number): boolean => part.free === null || part.free >= (part.unit === 'video_count' ? 1 : bytes);

/** Why a clip of `bytes` would be refused by the account's quota, or null when every limit has room for it. */
export function quotaRefusal(quota: VimeoQuota, bytes: number): 'quota' | null {
  return [quota.space, quota.periodic, quota.lifetime].every((part) => roomFor(part, bytes)) ? null : 'quota';
}

/** What a person chose for a video, as the window and the server's schema read it (`lib/publishing/options`). */
export type VimeoVideoFields = {
  readonly name: string;
  readonly description: string;
  readonly view: VimeoPrivacy;
  readonly comments: VimeoComments;
  readonly license: VimeoLicense | null;
};

/** Whether an address Vimeo handed back is one of its own, before a clip is sent to it. */
export function isVimeoUpload(link: string | null | undefined): link is string {
  if (!link) return false;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && (url.hostname === 'vimeo.com' || url.hostname.endsWith('.vimeo.com'));
  } catch {
    return false;
  }
}

const createdAnswer = z.object({
  uri: z.string().regex(/^\/videos\/\d{1,20}$/),
  link: z.string().url().max(2048),
  upload: z.object({ approach: z.string().max(20), upload_link: z.string().max(4096).optional() }),
});

export type CreatedVideo = { readonly videoId: string; readonly uploadLink: string; readonly link: string };

/** The video created with what was chosen, ready to take `size` bytes by tus at its upload address. */
export async function createVimeoVideo(input: { readonly token: string; readonly fields: VimeoVideoFields; readonly size: number }): Promise<PlatformResult<CreatedVideo>> {
  const { fields } = input;
  const body: Record<string, unknown> = {
    upload: { approach: 'tus', size: input.size },
    name: fields.name,
    description: fields.description,
    privacy: { view: fields.view, comments: fields.comments },
    ...(fields.license ? { license: fields.license } : {}),
  };
  const answer = await vimeoCall(input.token, { url: `${VIMEO_API}/me/videos`, method: 'POST', json: body }, createdAnswer);
  if (!answer.ok) return answer;
  const { uri, link, upload } = answer.value;
  if (upload.approach !== 'tus') return platformFail({ kind: 'malformed', detail: `Vimeo opened a ${oneLine(upload.approach)} upload, not tus.` });
  if (!isVimeoUpload(upload.upload_link)) return platformFail({ kind: 'malformed', detail: 'Vimeo gave an upload address that is not its own.' });
  return platformOk({ videoId: uri.slice('/videos/'.length), uploadLink: upload.upload_link, link });
}

/** The offset an answer says Vimeo reached, or null when it named none. */
function offsetOf(res: Response): number | null {
  const value = Number(res.headers.get('upload-offset'));
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** A send that may go on from where Vimeo stopped: the network's, or an offset that was not Vimeo's (409). */
const resumable = (error: PlatformError): boolean => error.kind === 'unreachable';

/** The clip's bytes from `offset` on, in one PATCH to the upload address; Vimeo's answer is the offset it reached. */
async function patchFrom(uploadLink: string, clip: ClipBytes, offset: number): Promise<PlatformResult<number>> {
  const part = offset > 0 ? fromOffset(clip, offset) : clip;
  let res: Response;
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: 'PATCH',
      headers: { 'tus-resumable': TUS_VERSION, 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' },
      body: sized(part),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      duplex: 'half',
    };
    res = await fetch(uploadLink, init);
  } catch (error) {
    await release(part);
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  if (res.status === 409) {
    await res.body?.cancel().catch(() => undefined);
    return platformFail({ kind: 'unreachable', detail: 'the offset sent was not the one Vimeo had' });
  }
  if (!res.ok) {
    const refused = await platformAnswer(res, z.unknown(), vimeoErrorOf);
    return refused.ok ? platformFail({ kind: 'malformed', detail: `HTTP ${res.status}` }) : refused;
  }
  await res.body?.cancel().catch(() => undefined);
  const reached = offsetOf(res);
  return reached === null ? platformFail({ kind: 'malformed', detail: 'Vimeo named no offset after the upload.' }) : platformOk(reached);
}

/** Where Vimeo stopped receiving the clip. */
async function offsetAtVimeo(uploadLink: string): Promise<PlatformResult<number>> {
  let res: Response;
  try {
    res = await fetch(uploadLink, {
      method: 'HEAD',
      headers: { 'tus-resumable': TUS_VERSION, accept: VIMEO_ACCEPT },
      redirect: 'manual',
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
    });
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }
  if (!res.ok) {
    const refused = await platformAnswer(res, z.unknown(), vimeoErrorOf);
    return refused.ok ? platformFail({ kind: 'malformed', detail: `HTTP ${res.status}` }) : refused;
  }
  const reached = offsetOf(res);
  return reached === null ? platformFail({ kind: 'malformed', detail: 'Vimeo named no offset for the upload.' }) : platformOk(reached);
}

/**
 * The clip's bytes sent to the upload address by tus, all of them: when a send ends short (the network, or an offset
 * Vimeo did not have), Vimeo is asked where it stopped and the clip, opened again, is sent from there, three sends in
 * all. A stream is sent once, so each resume opens the clip again (`reopen`).
 */
export async function sendVimeoBytes(input: {
  readonly uploadLink: string;
  readonly first: ClipBytes;
  readonly reopen: () => Promise<ClipBytes | null>;
}): Promise<PlatformResult<void>> {
  const { length } = input.first;
  let clip: ClipBytes | null = input.first;
  let offset = 0;
  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt += 1) {
    clip ??= await input.reopen();
    if (!clip) return platformFail({ kind: 'unreachable', detail: `the clip could not be opened again after ${offset} of ${length} bytes` });
    if (clip.length !== length) {
      await release(clip);
      return platformFail({ kind: 'malformed', detail: 'the clip changed length between two sends' });
    }
    const sent = await patchFrom(input.uploadLink, clip, offset);
    clip = null;
    if (sent.ok && sent.value >= length) return platformOk(undefined);
    if (!sent.ok && !resumable(sent.error)) return sent;
    const reached = await offsetAtVimeo(input.uploadLink);
    if (!reached.ok) return reached;
    if (reached.value >= length) return platformOk(undefined);
    offset = reached.value;
  }
  return platformFail({ kind: 'unreachable', detail: `Vimeo had ${offset} of ${length} bytes after ${SEND_ATTEMPTS} sends` });
}

const pictureAnswer = z.object({ uri: z.string().max(200).optional() });

/**
 * The frame at a moment of the video made its active thumbnail (ADR-157): `POST /videos/{video_id}/pictures` with
 * `time` and `active` (Vimeo's API description 3.4, operation `create_video_thumbnail`, scope `upload`; its guide
 * "Working with Thumbnail Uploads" gives `time` in seconds). Asked once the video is available, since nothing says
 * what Vimeo does before its transcode is done. Sent in whole seconds: no page says a fraction is taken.
 */
export async function setVimeoThumbnail(token: string, videoId: string, atMs: number): Promise<PlatformResult<null>> {
  if (!VIMEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'not a Vimeo video id' });
  const body = { time: Math.round(atMs / 1000), active: true };
  const answer = await vimeoCall(token, { url: `${VIMEO_API}/videos/${videoId}/pictures`, method: 'POST', json: body }, pictureAnswer);
  return answer.ok ? platformOk(null) : answer;
}

const VIDEO_FIELDS = 'uri,link,status,upload.status,transcode.status';

const progressAnswer = z.object({
  link: z.string().url().max(2048).optional(),
  status: z.string().max(40),
});

/** Where a video stands: still on its way, up, refused, or past the account's quota. */
export type VimeoState = 'processing' | 'published' | 'failed' | 'quota';

export type VimeoProgress = { readonly state: VimeoState; readonly link: string | null; readonly reason: string | null };

/** Vimeo's `status` words, each read as the state it means; any other is still on its way. */
const STATES: ReadonlyMap<string, VimeoState> = new Map([
  ['available', 'published'],
  ['uploading_error', 'failed'],
  ['transcoding_error', 'failed'],
  ['failed', 'failed'],
  ['unavailable', 'failed'],
  ['quota_exceeded', 'quota'],
  ['total_cap_exceeded', 'quota'],
]);

/** Where a video stands on Vimeo, asked with its status fields alone. */
export async function vimeoProgress(token: string, videoId: string): Promise<PlatformResult<VimeoProgress>> {
  if (!VIMEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'not a Vimeo video id' });
  const answer = await vimeoCall(token, { url: `${VIMEO_API}/videos/${videoId}?fields=${VIDEO_FIELDS}`, method: 'GET' }, progressAnswer);
  if (!answer.ok) return answer;
  const { status, link } = answer.value;
  const state = STATES.get(status) ?? 'processing';
  return platformOk({ state, link: link ?? null, reason: state === 'failed' || state === 'quota' ? status : null });
}

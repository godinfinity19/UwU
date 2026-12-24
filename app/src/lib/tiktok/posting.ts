import 'server-only';

import { z } from 'zod';

import { partsFailure, partsOf, release, type ClipBytes } from '@/lib/publishing/clip-bytes';
import { askAfterLoss } from '@/lib/publishing/lost-answer';
import { TIKTOK_PRIVACY_LEVELS, type TikTokPrivacy } from '@/lib/publishing/options/limits';
import type { TikTokCreator } from '@/lib/publishing/options/types';
import { platformFail, platformOk, saidNo, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { bearer, TIKTOK_API, tiktokCall, tiktokErrorOf } from './api';

/**
 * ── A clip posted to TikTok (ADR-118), or left in the creator's inbox (ADR-126) ──
 *
 * Direct Post, as TikTok's references read on 2026-11-18:
 *   · the creator's settings first (`creator_info/query`): the privacy levels the account offers, the interactions
 *     it has turned off, and the longest video it may post; the publish window shows them, and the server checks the
 *     choice against them again;
 *   · `video/init` with the post's fields and `source=FILE_UPLOAD`, which answers a publish id and an upload address;
 *   · the bytes in chunks of 5 to 64 MB, in order, each a PUT with its `Content-Range`, the count rounded down so the
 *     last chunk takes the rest (up to 128 MB); 206 until the last, 201 once TikTok has every byte;
 *   · `status/fetch` until the post is complete or failed (moderation can take hours), and once more, before that,
 *     when the last chunk's answer was lost: TikTok may hold the whole clip, and post it (BUG-72).
 * Until TikTok has reviewed the app, a post can come only from a private account and is seen by its owner alone
 * (`unaudited_client_can_only_post_to_private_accounts`, ISSUES INF-23). The clip is held one chunk at a time.
 *
 * A draft, as the upload references read on 2026-11-20 (scope `video.upload`): `inbox/video/init` with the file
 * alone, the same chunks, and a status that stops at `SEND_TO_USER_INBOX`, where TikTok has sent the creator a
 * notification to finish the post in the app; its words, cover and visibility are chosen there, never by us.
 */

const MIB = 1024 * 1024;
/** Every chunk but the last: inside TikTok's 5 to 64 MB whichever way a megabyte is counted. */
const CHUNK_SIZE = 10 * MIB;
const MAX_CHUNKS = 1000;
/** How long one chunk may take: ten megabytes at a slow link, never an hour. */
const CHUNK_TIMEOUT_MS = 5 * 60_000;

/** A publish id: TikTok's own, up to 64 characters (`v_pub_file~v2-1.…`). */
export const PUBLISH_ID = /^[A-Za-z0-9_.~-]{1,64}$/;

export type ChunkPlan = { readonly chunkSize: number; readonly sizes: readonly number[] };

/** How a file of `size` bytes is cut: one chunk under 10 MiB, else 10 MiB chunks and a last one that takes the rest. */
export function tiktokChunkPlan(size: number): ChunkPlan | null {
  if (!Number.isInteger(size) || size <= 0) return null;
  if (size < CHUNK_SIZE) return { chunkSize: size, sizes: [size] };
  const count = Math.floor(size / CHUNK_SIZE);
  if (count > MAX_CHUNKS) return null;
  const sizes = Array.from({ length: count }, (_, i) => (i < count - 1 ? CHUNK_SIZE : size - CHUNK_SIZE * (count - 1)));
  return { chunkSize: CHUNK_SIZE, sizes };
}

/** What a person chose for a TikTok post, as the publish window and the server's schema read it. */
export type TikTokPostFields = {
  readonly caption: string;
  readonly privacy: TikTokPrivacy;
  readonly allowComments: boolean;
  readonly allowDuet: boolean;
  readonly allowStitch: boolean;
  readonly coverAtMs: number | null;
  /** a paid partnership promoting someone else */
  readonly brandContent: boolean;
  /** promoting the creator's own business */
  readonly brandOrganic: boolean;
  readonly aiLabel: boolean;
};

/** The file as an upload's `source_info` names it: sent by us, in the plan's chunks. */
function fileSource(plan: ChunkPlan): Record<string, unknown> {
  const size = plan.sizes.reduce((sum, chunk) => sum + chunk, 0);
  return { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.sizes.length };
}

/** The body `video/init` is sent: the post's fields as TikTok names them, and the file's plan. Exported for its tests. */
export function tiktokPostBody(fields: TikTokPostFields, plan: ChunkPlan): { post_info: Record<string, unknown>; source_info: Record<string, unknown> } {
  const post: Record<string, unknown> = {
    title: fields.caption,
    privacy_level: fields.privacy,
    disable_comment: !fields.allowComments,
    disable_duet: !fields.allowDuet,
    disable_stitch: !fields.allowStitch,
  };
  if (fields.coverAtMs !== null) post.video_cover_timestamp_ms = fields.coverAtMs;
  post.brand_content_toggle = fields.brandContent;
  post.brand_organic_toggle = fields.brandOrganic;
  post.is_aigc = fields.aiLabel;
  return { post_info: post, source_info: fileSource(plan) };
}

/** The body `inbox/video/init` is sent: the file alone, since the creator writes the post in TikTok. Exported for its tests. */
export function tiktokDraftBody(plan: ChunkPlan): { source_info: Record<string, unknown> } {
  return { source_info: fileSource(plan) };
}

/** Whether an address TikTok handed back is its own upload host, before a clip is sent to it. Exported for its tests. */
export function isTikTokUpload(location: string | null): location is string {
  if (!location) return false;
  try {
    const url = new URL(location);
    return url.protocol === 'https:' && (url.hostname === 'tiktokapis.com' || url.hostname.endsWith('.tiktokapis.com'));
  } catch {
    return false;
  }
}

const creatorAnswer = z.object({
  creator_avatar_url: z.string().max(2000).optional(),
  creator_username: z.string().max(100).optional(),
  creator_nickname: z.string().max(300).optional(),
  privacy_level_options: z.array(z.string().max(40)).max(10),
  comment_disabled: z.boolean().optional(),
  duet_disabled: z.boolean().optional(),
  stitch_disabled: z.boolean().optional(),
  max_video_post_duration_sec: z.number().int().positive().optional(),
});

export type { TikTokCreator };

const isPrivacy = (value: string): value is TikTokPrivacy => (TIKTOK_PRIVACY_LEVELS as readonly string[]).includes(value);

/** The creator's settings now: TikTok asks every post page to read them fresh. */
export async function readTikTokCreator(token: string): Promise<PlatformResult<TikTokCreator>> {
  const answer = await tiktokCall({ url: `${TIKTOK_API}/v2/post/publish/creator_info/query/`, method: 'POST', headers: bearer(token), json: {} }, creatorAnswer);
  if (!answer.ok) return answer;
  const info = answer.value;
  return platformOk({
    nickname: oneLine(info.creator_nickname ?? info.creator_username ?? ''),
    username: info.creator_username ? oneLine(info.creator_username) : null,
    privacyOptions: info.privacy_level_options.filter(isPrivacy),
    commentDisabled: info.comment_disabled ?? false,
    duetDisabled: info.duet_disabled ?? false,
    stitchDisabled: info.stitch_disabled ?? false,
    maxSeconds: info.max_video_post_duration_sec ?? null,
  });
}

const initAnswer = z.object({ publish_id: z.string().regex(PUBLISH_ID), upload_url: z.string().max(2048).optional() });

/** Where an upload is opened: a post with its fields, or a draft for the creator's inbox. */
const DIRECT_POST_INIT = `${TIKTOK_API}/v2/post/publish/video/init/`;
const INBOX_INIT = `${TIKTOK_API}/v2/post/publish/inbox/video/init/`;

/** An upload opened at `url` with `body`; its id, and the address its bytes go to. */
async function openUpload(token: string, url: string, body: Record<string, unknown>): Promise<PlatformResult<{ readonly publishId: string; readonly uploadUrl: string }>> {
  const answer = await tiktokCall({ url, method: 'POST', headers: bearer(token), json: body }, initAnswer);
  if (!answer.ok) return answer;
  const uploadUrl = answer.value.upload_url ?? null;
  if (!isTikTokUpload(uploadUrl)) return platformFail({ kind: 'malformed', detail: 'TikTok gave an upload address that is not its own.' });
  return platformOk({ publishId: answer.value.publish_id, uploadUrl });
}

/** One chunk sent, its place in the file named in `Content-Range`: 206 until the file's end, then 201 once TikTok has every byte. */
async function sendChunk(uploadUrl: string, chunk: Uint8Array, offset: number, total: number): Promise<PlatformResult<void>> {
  const end = offset + chunk.byteLength;
  let res: Response;
  try {
    res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${offset}-${end - 1}/${total}` },
      body: chunk,
      redirect: 'manual',
      signal: AbortSignal.timeout(CHUNK_TIMEOUT_MS),
    });
  } catch (error) {
    return platformFail(partsFailure(error));
  }
  const expected = end === total ? res.status === 201 || res.status === 200 : res.status === 206;
  if (!expected) {
    const answer = await platformAnswer(res, z.unknown(), tiktokErrorOf);
    return answer.ok ? platformFail({ kind: 'malformed', detail: `TikTok answered a chunk with HTTP ${res.status}.` }) : answer;
  }
  await res.body?.cancel().catch(() => undefined);
  return platformOk(undefined);
}

/**
 * The clip's bytes to TikTok in the plan's chunks, read from the engine one chunk at a time. The last chunk's answer
 * can be lost after TikTok took it, so it is a failure only once TikTok, asked, does not hold the clip (`isHeld`).
 */
async function uploadTikTokChunks(uploadUrl: string, clip: ClipBytes, plan: ChunkPlan, isHeld: () => Promise<boolean>): Promise<PlatformResult<void>> {
  let offset = 0;
  const parts = partsOf(clip, plan.sizes);
  try {
    for await (const chunk of parts) {
      const sent = await sendChunk(uploadUrl, chunk, offset, clip.length);
      offset += chunk.byteLength;
      if (sent.ok) continue;
      const inDoubt = offset === clip.length && !saidNo(sent.error);
      return inDoubt && (await isHeld()) ? platformOk(undefined) : sent;
    }
    return platformOk(undefined);
  } catch (error) {
    // a chunk that could not be read is the engine's: its stream failed, or ended before the length it declared
    return platformFail(partsFailure(error));
  } finally {
    // leaving the loop early (a refused chunk) lets the engine's read go now
    await parts.return(undefined);
  }
}

/** A clip on its way to TikTok. `askWaitsMs`: how long TikTok is given before each ask about a lost answer (`ASK_WAITS_MS`); tests give none. */
type Sending = { readonly token: string; readonly clip: ClipBytes; readonly askWaitsMs?: readonly number[] };

/** A clip sent: the upload opened at `url` with the body its plan gives, then its bytes; the publish id to follow it by. */
async function sendClip(
  { token, clip, askWaitsMs }: Sending,
  url: string,
  bodyOf: (plan: ChunkPlan) => Record<string, unknown>,
): Promise<PlatformResult<{ readonly publishId: string }>> {
  const plan = tiktokChunkPlan(clip.length);
  if (!plan) {
    await release(clip);
    return platformFail({ kind: 'malformed', detail: 'The clip has no size TikTok can take.' });
  }
  const started = await openUpload(token, url, bodyOf(plan));
  if (!started.ok) {
    await release(clip);
    return started;
  }
  const { publishId, uploadUrl } = started.value;
  const sent = await uploadTikTokChunks(uploadUrl, clip, plan, () => holdsClip(publishId, token, clip.length, askWaitsMs));
  return sent.ok ? platformOk({ publishId }) : sent;
}

/** A clip posted: the post opened with its fields, then its bytes; the publish id to follow it by. */
export async function postTikTokClip(input: Sending & { readonly fields: TikTokPostFields }): Promise<PlatformResult<{ readonly publishId: string }>> {
  return sendClip(input, DIRECT_POST_INIT, (plan) => tiktokPostBody(input.fields, plan));
}

/** A clip sent to the creator's inbox as a draft: the file alone, then its bytes; the publish id to follow it by. */
export async function sendTikTokDraft(input: Sending): Promise<PlatformResult<{ readonly publishId: string }>> {
  return sendClip(input, INBOX_INIT, tiktokDraftBody);
}

const statusAnswer = z.object({
  status: z.string().max(60),
  fail_reason: z.string().max(200).optional(),
  // ids are kept only as text: a post id is longer than a JavaScript number holds exactly
  publicaly_available_post_id: z.array(z.union([z.string().max(64), z.number()])).max(10).optional(),
  // what TikTok counts of a file it is being sent; one it writes another way counts as none, never as no answer
  uploaded_bytes: z.number().int().nonnegative().optional().catch(undefined),
});

/** Where a post stands: still being processed, a draft in the creator's inbox, up, or refused. */
export type TikTokPostState = 'processing' | 'inbox' | 'published' | 'failed';

export type TikTokProgress = { readonly state: TikTokPostState; readonly postId: string | null; readonly reason: string | null };

/** Where a post stands from TikTok's status. Exported for its tests. */
export function tiktokStateOf(answer: z.infer<typeof statusAnswer>): TikTokProgress {
  const postId = answer.publicaly_available_post_id?.find((id): id is string => typeof id === 'string' && /^[0-9]{1,30}$/.test(id)) ?? null;
  if (answer.status === 'PUBLISH_COMPLETE') return { state: 'published', postId, reason: null };
  if (answer.status === 'FAILED') return { state: 'failed', postId: null, reason: answer.fail_reason ?? 'failed' };
  // a draft's last word from TikTok: the creator has been notified, and finishes the post in the app
  if (answer.status === 'SEND_TO_USER_INBOX') return { state: 'inbox', postId: null, reason: null };
  return { state: 'processing', postId: null, reason: null };
}

/** A post's status as TikTok gives it. */
async function readStatus(publishId: string, token: string): Promise<PlatformResult<z.infer<typeof statusAnswer>>> {
  if (!PUBLISH_ID.test(publishId)) return platformFail({ kind: 'malformed', detail: 'A publish id was not one.' });
  return tiktokCall({ url: `${TIKTOK_API}/v2/post/publish/status/fetch/`, method: 'POST', headers: bearer(token), json: { publish_id: publishId } }, statusAnswer);
}

/** Where one post stands on TikTok now. */
export async function tiktokProgress(publishId: string, token: string): Promise<PlatformResult<TikTokProgress>> {
  const answer = await readStatus(publishId, token);
  return answer.ok ? platformOk(tiktokStateOf(answer.value)) : answer;
}

/**
 * Whether TikTok holds the whole clip of a post it gave no answer about: the post is past its upload, or TikTok counts
 * every byte. One TikTok has refused by then is held too: its status says why at the next ask, as for any post.
 */
async function holdsClip(publishId: string, token: string, total: number, waitsMs?: readonly number[]): Promise<boolean> {
  const held = await askAfterLoss(async () => {
    const answer = await readStatus(publishId, token);
    if (!answer.ok) return null;
    const { status, uploaded_bytes: counted = 0 } = answer.value;
    return status !== 'PROCESSING_UPLOAD' || counted >= total ? true : null;
  }, waitsMs);
  return held !== null;
}

/** A post's address on TikTok, when its account's name and the post's id are known. */
export function tiktokLink(username: string | null, postId: string | null): string | null {
  if (!username || !postId || !/^[A-Za-z0-9._]{1,64}$/.test(username) || !/^[0-9]{1,30}$/.test(postId)) return null;
  return `https://www.tiktok.com/@${username}/video/${postId}`;
}

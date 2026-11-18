import 'server-only';

import { z } from 'zod';

import { release, type ClipBytes } from '@/lib/publishing/clip-bytes';
import { TIKTOK_PRIVACY_LEVELS, type TikTokPrivacy } from '@/lib/publishing/options/limits';
import type { TikTokCreator } from '@/lib/publishing/options/types';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { bearer, TIKTOK_API, tiktokCall, tiktokErrorOf } from './api';

/**
 * ── A clip posted to TikTok (ADR-118) ────────────────────────────────────────
 *
 * Direct Post, as TikTok's references read on 2026-11-18:
 *   · the creator's settings first (`creator_info/query`): the privacy levels the account offers, the interactions
 *     it has turned off, and the longest video it may post; the publish window shows them, and the server checks the
 *     choice against them again;
 *   · `video/init` with the post's fields and `source=FILE_UPLOAD`, which answers a publish id and an upload address;
 *   · the bytes in chunks of 5 to 64 MB, in order, each a PUT with its `Content-Range`, the count rounded down so the
 *     last chunk takes the rest (up to 128 MB); 206 until the last, 201 once TikTok has every byte;
 *   · `status/fetch` until the post is complete or failed (moderation can take hours).
 * Until TikTok has reviewed the app, a post can come only from a private account and is seen by its owner alone
 * (`unaudited_client_can_only_post_to_private_accounts`, ISSUES INF-23). The clip is held one chunk at a time.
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
  const size = plan.sizes.reduce((sum, chunk) => sum + chunk, 0);
  return { post_info: post, source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.sizes.length } };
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

/** A post opened with its fields; its id, and the address its bytes go to. */
async function startTikTokPost(token: string, fields: TikTokPostFields, plan: ChunkPlan): Promise<PlatformResult<{ readonly publishId: string; readonly uploadUrl: string }>> {
  const answer = await tiktokCall({ url: `${TIKTOK_API}/v2/post/publish/video/init/`, method: 'POST', headers: bearer(token), json: tiktokPostBody(fields, plan) }, initAnswer);
  if (!answer.ok) return answer;
  const uploadUrl = answer.value.upload_url ?? null;
  if (!isTikTokUpload(uploadUrl)) return platformFail({ kind: 'malformed', detail: 'TikTok gave an upload address that is not its own.' });
  return platformOk({ publishId: answer.value.publish_id, uploadUrl });
}

/** Exactly `size` bytes from what has been read so far, and what is left over after them. */
function take(held: readonly Uint8Array[], size: number): { readonly chunk: Uint8Array; readonly rest: Uint8Array[] } {
  const chunk = new Uint8Array(size);
  let filled = 0;
  const rest: Uint8Array[] = [];
  for (const piece of held) {
    if (filled >= size) {
      rest.push(piece);
      continue;
    }
    const used = Math.min(piece.byteLength, size - filled);
    chunk.set(piece.subarray(0, used), filled);
    filled += used;
    if (used < piece.byteLength) rest.push(piece.subarray(used));
  }
  return { chunk, rest };
}

/** One chunk sent: its place in the file named in `Content-Range`. */
async function sendChunk(uploadUrl: string, chunk: Uint8Array, offset: number, total: number): Promise<Response> {
  return fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${offset}-${offset + chunk.byteLength - 1}/${total}` },
    body: chunk,
    redirect: 'manual',
    signal: AbortSignal.timeout(CHUNK_TIMEOUT_MS),
  });
}

/** The clip's bytes to TikTok in the plan's chunks, read from the engine one chunk at a time. */
async function uploadTikTokChunks(uploadUrl: string, clip: ClipBytes, plan: ChunkPlan): Promise<PlatformResult<void>> {
  const reader = clip.body.getReader();
  let held: Uint8Array[] = [];
  let heldBytes = 0;
  let offset = 0;
  try {
    for (const [index, size] of plan.sizes.entries()) {
      while (heldBytes < size) {
        const { done, value } = await reader.read();
        if (done) break;
        held.push(value);
        heldBytes += value.byteLength;
      }
      if (heldBytes < size) return platformFail({ kind: 'malformed', detail: 'The clip ended before its declared length.' });
      const { chunk, rest } = take(held, size);
      held = rest;
      heldBytes -= size;
      const res = await sendChunk(uploadUrl, chunk, offset, clip.length);
      offset += size;
      const last = index === plan.sizes.length - 1;
      const expected = last ? res.status === 201 || res.status === 200 : res.status === 206;
      if (!expected) {
        const answer = await platformAnswer(res, z.unknown(), tiktokErrorOf);
        return answer.ok ? platformFail({ kind: 'malformed', detail: `TikTok answered a chunk with HTTP ${res.status}.` }) : answer;
      }
      await res.body?.cancel().catch(() => undefined);
    }
    return platformOk(undefined);
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** A clip posted: the post opened with its fields, then its bytes; the publish id to follow it by. */
export async function postTikTokClip(input: { readonly token: string; readonly fields: TikTokPostFields; readonly clip: ClipBytes }): Promise<PlatformResult<{ readonly publishId: string }>> {
  const plan = tiktokChunkPlan(input.clip.length);
  if (!plan) {
    await release(input.clip);
    return platformFail({ kind: 'malformed', detail: 'The clip has no size TikTok can take.' });
  }
  const started = await startTikTokPost(input.token, input.fields, plan);
  if (!started.ok) {
    await release(input.clip);
    return started;
  }
  const sent = await uploadTikTokChunks(started.value.uploadUrl, input.clip, plan);
  return sent.ok ? platformOk({ publishId: started.value.publishId }) : sent;
}

const statusAnswer = z.object({
  status: z.string().max(60),
  fail_reason: z.string().max(200).optional(),
  // ids are kept only as text: a post id is longer than a JavaScript number holds exactly
  publicaly_available_post_id: z.array(z.union([z.string().max(64), z.number()])).max(10).optional(),
});

export type TikTokPostState = 'processing' | 'published' | 'failed';

export type TikTokProgress = { readonly state: TikTokPostState; readonly postId: string | null; readonly reason: string | null };

/** Where a post stands from TikTok's status. Exported for its tests. */
export function tiktokStateOf(answer: z.infer<typeof statusAnswer>): TikTokProgress {
  const postId = answer.publicaly_available_post_id?.find((id): id is string => typeof id === 'string' && /^[0-9]{1,30}$/.test(id)) ?? null;
  if (answer.status === 'PUBLISH_COMPLETE') return { state: 'published', postId, reason: null };
  if (answer.status === 'FAILED') return { state: 'failed', postId: null, reason: answer.fail_reason ?? 'failed' };
  return { state: 'processing', postId: null, reason: null };
}

/** Where one post stands on TikTok now. */
export async function tiktokProgress(publishId: string, token: string): Promise<PlatformResult<TikTokProgress>> {
  if (!PUBLISH_ID.test(publishId)) return platformFail({ kind: 'malformed', detail: 'A publish id was not one.' });
  const answer = await tiktokCall({ url: `${TIKTOK_API}/v2/post/publish/status/fetch/`, method: 'POST', headers: bearer(token), json: { publish_id: publishId } }, statusAnswer);
  return answer.ok ? platformOk(tiktokStateOf(answer.value)) : answer;
}

/** A post's address on TikTok, when its account's name and the post's id are known. */
export function tiktokLink(username: string | null, postId: string | null): string | null {
  if (!username || !postId || !/^[A-Za-z0-9._]{1,64}$/.test(username) || !/^[0-9]{1,30}$/.test(postId)) return null;
  return `https://www.tiktok.com/@${username}/video/${postId}`;
}

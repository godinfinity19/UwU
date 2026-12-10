import 'server-only';

import { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';
import { base64Of, clipForm, release, type ClipBytes } from '@/lib/publishing/clip-bytes';
import { imageTypeOf } from '@/lib/publishing/images';
import type { PinterestBoard } from '@/lib/publishing/options/types';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { oneLine } from '@/lib/text';

import { bearer, PINTEREST_API, PINTEREST_ID, pinterestCall } from './api';

/**
 * ── A clip posted to Pinterest as a video Pin (ADR-121) ─────────────────────
 *
 * Pinterest's video Pin guide and its API reference (read 2026-11-18): `POST /v5/media` with `media_type: video`
 * answers the media's id, an `upload_url` on Pinterest's own S3 bucket and the `upload_parameters` to send with it;
 * the file goes there as a form, every parameter first and the file last, with no bearer token, and S3 answers 204;
 * `GET /v5/media/{id}` reads it until `succeeded`; then `POST /v5/pins` makes the Pin on a board, with the media's id
 * and a cover image (a video Pin is refused without one), here sent as Base64. The clip is streamed into S3 and never
 * held whole.
 */

const UPLOAD_TIMEOUT_MS = 15 * 60_000;
/** The most boards read for the window, a page of 100 at a time; an account rarely has more. */
const BOARDS_MAX_PAGES = 3;

/** Pinterest's own upload bucket: the only host a clip is sent to. */
const UPLOAD_HOST = /^pinterest-media-upload\.s3(-accelerate)?(\.[a-z0-9-]+)?\.amazonaws\.com$/;

const boardsAnswer = z.object({
  items: z
    .array(z.object({ id: z.string().regex(PINTEREST_ID), name: z.string().max(500), privacy: z.string().max(40).optional() }))
    .max(250),
  bookmark: z.string().max(2000).nullable().optional(),
});

/** The account's boards a Pin can go on, as the window offers them. */
export async function listPinterestBoards(token: string): Promise<PlatformResult<readonly PinterestBoard[]>> {
  const boards: PinterestBoard[] = [];
  let bookmark: string | null = null;
  for (let page = 0; page < BOARDS_MAX_PAGES; page += 1) {
    const params: URLSearchParams = new URLSearchParams({ page_size: '100', ...(bookmark ? { bookmark } : {}) });
    const answer: PlatformResult<z.infer<typeof boardsAnswer>> = await pinterestCall(
      { url: `${PINTEREST_API}/v5/boards?${params.toString()}`, method: 'GET', headers: bearer(token) },
      boardsAnswer,
    );
    if (!answer.ok) return answer;
    boards.push(...answer.value.items.map((board) => ({ id: board.id, name: oneLine(board.name) || board.id })));
    bookmark = answer.value.bookmark ?? null;
    if (!bookmark) break;
  }
  return platformOk(boards);
}

const boardAnswer = z.object({ id: z.string().regex(PINTEREST_ID) });

/**
 * Whether a board still stands, asked before a held Pin's clip is uploaded (ADR-157): `GET /v5/boards/{board_id}`
 * (scope `boards:read`; its API description 5.32.0, read 2026-12-09) answers the board, or 404 when it cannot be found.
 * Pinterest names no code for a deleted board, so a 404 is read as gone; every other refusal is said as it is. An id
 * that is not one of Pinterest's is no board, and is never put in an address.
 */
export async function readPinterestBoard(token: string, boardId: string): Promise<PlatformResult<'here' | 'gone'>> {
  if (!PINTEREST_ID.test(boardId)) return platformOk('gone');
  const answer = await pinterestCall({ url: `${PINTEREST_API}/v5/boards/${boardId}`, method: 'GET', headers: bearer(token) }, boardAnswer);
  if (answer.ok) return platformOk('here');
  return answer.error.kind === 'rejected' && answer.error.status === 404 ? platformOk('gone') : platformFail(answer.error);
}

const registered = z.object({
  media_id: z.string().regex(PINTEREST_ID),
  upload_url: z.string().max(2048),
  upload_parameters: z.record(z.string().regex(/^[A-Za-z0-9._-]{1,100}$/), z.string().max(8192)),
});

/** S3's refusal of a form upload, read from its XML for the server's log. */
async function s3Refusal(res: Response): Promise<string> {
  const read = await readCappedText(res, 4096);
  const text = read.ok ? read.text : '';
  const code = /<Code>([^<]{1,100})<\/Code>/.exec(text)?.[1];
  const message = /<Message>([^<]{1,300})<\/Message>/.exec(text)?.[1];
  return oneLine([code, message].filter(Boolean).join(': ')) || `HTTP ${res.status}`;
}

/** Whether an address Pinterest handed back is its own upload bucket, before a clip is sent to it. Exported for its tests. */
export function isPinterestUpload(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && UPLOAD_HOST.test(url.hostname) && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

/** The clip registered and streamed into Pinterest's bucket; its media id, for one Pin. */
export async function uploadPinterestVideo(input: { readonly token: string; readonly clip: ClipBytes }): Promise<PlatformResult<{ readonly mediaId: string }>> {
  const opened = await pinterestCall({ url: `${PINTEREST_API}/v5/media`, method: 'POST', headers: bearer(input.token), json: { media_type: 'video' } }, registered);
  if (!opened.ok) {
    await release(input.clip);
    return opened;
  }
  const { media_id: mediaId, upload_url: address, upload_parameters: fields } = opened.value;
  const form = isPinterestUpload(address) ? clipForm(fields, input.clip, 'clip.mp4') : null;
  if (!form) {
    await release(input.clip);
    return platformFail({ kind: 'malformed', detail: 'Pinterest gave an upload that is not its own bucket, or one that cannot be written.' });
  }
  let res: Response;
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: { 'content-type': form.type },
      body: form.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      duplex: 'half',
    };
    res = await fetch(address, init);
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  if (!res.ok) return platformFail({ kind: 'rejected', status: res.status, code: null, detail: await s3Refusal(res) });
  await res.body?.cancel().catch(() => undefined);
  return platformOk({ mediaId });
}

/** Where Pinterest stands on an uploaded video: ready for a Pin, still processing, or refused. */
export type PinterestMediaState = 'ready' | 'processing' | 'failed';

const mediaAnswer = z.object({ media_id: z.string().regex(PINTEREST_ID).optional(), status: z.string().max(40) });

export async function pinterestMediaState(input: { readonly token: string; readonly mediaId: string }): Promise<PlatformResult<PinterestMediaState>> {
  if (!PINTEREST_ID.test(input.mediaId)) return platformFail({ kind: 'malformed', detail: 'A media id was not one.' });
  const answer = await pinterestCall({ url: `${PINTEREST_API}/v5/media/${input.mediaId}`, method: 'GET', headers: bearer(input.token) }, mediaAnswer);
  if (!answer.ok) return answer;
  const status = answer.value.status;
  return platformOk(status === 'succeeded' ? 'ready' : status === 'failed' ? 'failed' : 'processing');
}

/**
 * The media read every `everyMs` until Pinterest has processed it or `budgetMs` has passed: a Pin carries its cover
 * in the same request, and the cover is never kept, so the send waits here (Pinterest's guide: usually seconds).
 * `sleep` is the tests' own clock.
 */
export async function awaitPinterestMedia(input: {
  readonly token: string;
  readonly mediaId: string;
  readonly budgetMs: number;
  readonly everyMs: number;
  readonly sleep?: (ms: number) => Promise<void>;
}): Promise<PlatformResult<PinterestMediaState>> {
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let waited = 0; ; waited += input.everyMs) {
    const state = await pinterestMediaState(input);
    if (!state.ok || state.value !== 'processing' || waited + input.everyMs > input.budgetMs) return state;
    await sleep(input.everyMs);
  }
}

/** What a Pin says about itself, beyond its video and its cover. */
export type PinFields = {
  readonly boardId: string;
  readonly title: string;
  readonly description: string;
  readonly link: string;
  readonly altText: string;
  readonly aiModified: boolean;
};

const pinAnswer = z.object({ id: z.string().regex(PINTEREST_ID) });

/** The Pin, with its processed video and its cover; its id. A Pin is never sent twice: a failed send is not tried again. */
export async function createPin(input: {
  readonly token: string;
  readonly mediaId: string;
  readonly cover: Uint8Array;
  readonly fields: PinFields;
}): Promise<PlatformResult<{ readonly pinId: string }>> {
  const type = imageTypeOf(input.cover);
  const { boardId, title, description, link, altText, aiModified } = input.fields;
  if (!type || !PINTEREST_ID.test(boardId)) return platformFail({ kind: 'malformed', detail: 'The cover or the board was not one Pinterest takes.' });
  const answer = await pinterestCall(
    {
      url: `${PINTEREST_API}/v5/pins`,
      method: 'POST',
      headers: bearer(input.token),
      json: {
        board_id: boardId,
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(link ? { link } : {}),
        ...(altText ? { alt_text: altText } : {}),
        ...(aiModified ? { ai_disclosures: { values: ['AI_MODIFIED'] } } : {}),
        media_source: { source_type: 'video_id', media_id: input.mediaId, cover_image_content_type: type, cover_image_data: base64Of(input.cover) },
      },
    },
    pinAnswer,
  );
  return answer.ok ? platformOk({ pinId: answer.value.id }) : answer;
}

/** A Pin's address. */
export const pinLink = (pinId: string): string => `https://www.pinterest.com/pin/${pinId}/`;

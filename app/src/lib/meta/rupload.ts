import 'server-only';

import { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';
import { release, REQUEST_BYTES_MAX, sendResumable, type ClipBytes, type Reopen, type StretchAnswer } from '@/lib/publishing/clip-bytes';
import { ASK_WAITS_MS, askAfterLoss } from '@/lib/publishing/lost-answer';
import { carrying } from '@/lib/publishing/sized-body';
import { oneLine } from '@/lib/text';

import {
  GRAPH_ID,
  GRAPH_VERSION,
  graphCall,
  graphErrorOf,
  MAX_ANSWER_BYTES,
  metaFail,
  metaOk,
  type MetaAuth,
  type MetaResult,
} from './graph';

/**
 * ── A clip into Meta's resumable upload (`rupload.facebook.com`) ─────────────
 *
 * The one door every Meta video goes through (`reels.ts`, `stories.ts`): a Facebook video's (`video-upload`) and an
 * Instagram container's (`ig-api-upload`). A clip one request can carry goes as its bytes, streamed from the engine in
 * that request and never held whole. A larger one goes as an address of ours Meta fetches it from itself (ADR-172): no
 * request of ours may carry more than 95 MiB, and Meta keeps no byte of a request the Worker cuts (BUG-61).
 */

const RUPLOAD_ORIGIN = 'https://rupload.facebook.com';
/** How long one request of an upload may take: up to 95 MiB at a slow link, or Meta fetching a clip, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

/** Meta's two doors of its resumable upload: a Facebook video's, and an Instagram container's. */
export type UploadDoor = 'video-upload' | 'ig-api-upload';

/**
 * What a Meta upload sends (ADR-172): a clip's bytes from the engine, with the same clip opened again to go on from what
 * Meta holds; or an address Meta fetches the clip from itself (`clip-fetch.ts`). Bytes also know how to become that
 * address, for a file Meta refused on this door (`sourceAgain`); it is made only when asked for, since it lasts half an
 * hour.
 */
export type MetaSource =
  | { readonly kind: 'bytes'; readonly clip: ClipBytes; readonly reopen: Reopen; readonly address: () => Promise<string | null> }
  | { readonly kind: 'address'; readonly url: string };

/** A source let go of without being sent: a clip's stream is cancelled; an address holds nothing open. */
export async function releaseSource(source: MetaSource): Promise<void> {
  if (source.kind === 'bytes') await release(source.clip);
}

/**
 * A clip for its second send, after Meta refused its file here. It goes as an address where one can be made: this door
 * processes a file inside the upload request and refused a clip of 152 seconds twice in a little over a minute (31
 * December 2026, BUG-32), while an address is fetched and processed in the background. Without one, the clip is opened
 * from the engine again; null when that cannot be done either.
 */
export async function sourceAgain(source: MetaSource): Promise<MetaSource | null> {
  if (source.kind === 'address') return source;
  const url = await source.address();
  if (url) return { kind: 'address', url };
  const clip = await source.reopen();
  return clip ? { ...source, clip } : null;
}

/** How long a lost request waits on Meta: a read of what it holds after each of `readWaitsMs`, until it holds the clip (`lost-answer.ts`). */
export type UploadTiming = { readonly readWaitsMs: readonly number[] };
const UPLOAD_TIMING: UploadTiming = { readWaitsMs: ASK_WAITS_MS };

/** The upload's own success, as its pages write it: `{"success":true,"message":"Upload successful."}`. */
const uploaded = z.object({ success: z.literal(true) });
/** Meta's refusal of an upload, as its pages write one: its type and message under `debug_info`. */
const uploadRefusal = z.object({ debug_info: z.object({ type: z.string().max(200).optional(), message: z.string().max(4000).optional() }) });

/** A count of bytes as Meta writes one: a number, or a number in a string. */
const byteCount = z.union([z.number().int().nonnegative(), z.string().regex(/^[0-9]{1,15}$/).transform(Number)]);
const phaseStatus = z.string().max(64).optional();
/** An Instagram container's upload, as its page reads it back: `bytes_transferred`, with two r's, once it holds some. */
const containerUpload = z.object({
  video_status: z.object({ uploading_phase: z.object({ status: phaseStatus, bytes_transferred: byteCount.optional() }).optional() }).optional(),
});
/** A Facebook video's upload, as its page reads it back: `bytes_transfered`, with one. */
const videoUpload = z.object({
  status: z.object({ uploading_phase: z.object({ status: phaseStatus, bytes_transfered: byteCount.optional() }).optional() }).optional(),
});

/** What Meta holds of an upload: the bytes it names (none until it names a count), and the phase it says the upload is in. */
type Held = { readonly bytes: number; readonly phase: string };

/** What Meta holds of an upload, read on the Graph API as each door's page names the count. */
const HELD_AT_META: Record<UploadDoor, (id: string, auth: MetaAuth) => Promise<MetaResult<Held>>> = {
  'ig-api-upload': async (id, auth) => {
    const read = await graphCall({ method: 'GET', path: `/${id}`, params: { fields: 'video_status' }, auth }, containerUpload);
    const phase = read.ok ? read.value.video_status?.uploading_phase : undefined;
    return read.ok ? metaOk({ bytes: phase?.bytes_transferred ?? 0, phase: phase?.status ?? 'unnamed' }) : read;
  },
  'video-upload': async (id, auth) => {
    const read = await graphCall({ method: 'GET', path: `/${id}`, params: { fields: 'status' }, auth }, videoUpload);
    const phase = read.ok ? read.value.status?.uploading_phase : undefined;
    return read.ok ? metaOk({ bytes: phase?.bytes_transfered ?? 0, phase: phase?.status ?? 'unnamed' }) : read;
  },
};

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Meta's answer to a request of the upload: done when it says success; a refusal in Meta's own words when it gives a
 * `debug_info` (its type and message, whatever the status); a Graph error otherwise. Any other answer is kept, on one
 * line, for the server's log.
 */
async function uploadAnswerOf(res: Response): Promise<MetaResult<void>> {
  const read = await readCappedText(res, MAX_ANSWER_BYTES);
  if (!read.ok) {
    return metaFail(
      read.reason === 'tooLarge' ? { kind: 'malformed', detail: 'Meta answered with more than 1 MB.' } : { kind: 'unreachable', detail: 'The answer was cut off before it ended.' },
    );
  }
  const body = jsonOf(read.text);
  const refusal = uploadRefusal.safeParse(body);
  if (refusal.success) {
    const { type, message } = refusal.data.debug_info;
    const words = oneLine([type, message].filter(Boolean).join(': '));
    return metaFail({ kind: 'rejected', status: res.status, code: null, detail: words || `HTTP ${res.status}` });
  }
  if (!res.ok) return metaFail(graphErrorOf(res.status, read.text, res.headers));
  if (uploaded.safeParse(body).success) return metaOk(undefined);
  return metaFail({ kind: 'malformed', detail: `Meta answered the upload with neither a success nor a refusal: ${oneLine(read.text)}` });
}

/** One request of an upload: where it went, and the part of the clip it carried, from its `offset` to the clip's end. */
type Request = { readonly door: UploadDoor; readonly id: string; readonly auth: MetaAuth; readonly total: number; readonly from: number };

/**
 * What Meta holds after a request that was lost on the way, or whose answer the network cut off: read after each wait
 * until it holds the clip, as Meta's pages describe resuming an upload from the count they show (read 2026-12-17).
 * Meta holding the whole clip is the upload done, whatever happened to the answer; holding more than before, the next
 * request goes on from there; moved no further, the upload stops in words that say what Meta holds and what the request
 * met, as the network's failure.
 */
async function heldAfter(request: Request, timing: UploadTiming, thrown: string): Promise<StretchAnswer<void>> {
  let held: Held = { bytes: 0, phase: 'unread' };
  const said = await askAfterLoss<StretchAnswer<void>>(async () => {
    const read = await HELD_AT_META[request.door](request.id, request.auth);
    if (!read.ok) return { kind: 'failed', error: { ...read.error, detail: `Meta’s count could not be read after a request from byte ${request.from}: ${read.error.detail}` } };
    held = read.value;
    return held.bytes >= request.total ? { kind: 'done', value: undefined } : null;
  }, timing.readWaitsMs);
  if (said) return said;
  if (held.bytes > request.from) return { kind: 'kept', kept: held.bytes };
  const carried = request.total - request.from;
  return {
    kind: 'failed',
    error: {
      kind: 'unreachable',
      detail: `Meta holds ${held.bytes} of ${request.total} bytes (uploading phase ${held.phase}) after a request from byte ${request.from} that carried ${carried}; it was lost on the way (${thrown}).`,
    },
  };
}

/**
 * One request into Meta's resumable upload, from its first byte (`offset`) to the clip's end (`file_size`), as Meta's
 * pages show every request: one that ends short of the file is refused (`PartialRequestError`). When the network loses
 * it, or cuts its answer off, Meta is asked what it holds: it may hold the whole clip by then.
 */
async function postBytes(door: UploadDoor, id: string, auth: MetaAuth, total: number, part: ClipBytes, from: number, timing: UploadTiming): Promise<StretchAnswer<void>> {
  const request: Request = { door, id, auth, total, from };
  let res: Response;
  try {
    const init = carrying(part, {
      method: 'POST',
      headers: { authorization: `OAuth ${auth.token}`, offset: String(from), file_size: String(total), 'content-type': 'application/octet-stream' },
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    res = await fetch(`${RUPLOAD_ORIGIN}/${door}/${GRAPH_VERSION}/${id}`, init);
  } catch (error) {
    return heldAfter(request, timing, error instanceof Error ? oneLine(error.message) : 'upload failed');
  }
  const answer = await uploadAnswerOf(res);
  if (answer.ok) return { kind: 'done', value: undefined };
  // an answer the network cut off is a request lost on the way: Meta is asked what it holds, as after a throw
  if (answer.error.kind === 'unreachable') return heldAfter(request, timing, answer.error.detail);
  return { kind: 'failed', error: answer.error };
}

/**
 * A clip Meta fetches itself (ADR-172): the address in `file_url` and no body, as both doors' pages show a hosted file
 * ("Upload a public hosted video" on Instagram's, "Upload a Hosted File" on Facebook Reels', read 2026-12-17). Meta
 * answers it as it answers bytes.
 */
async function postAddress(door: UploadDoor, id: string, auth: MetaAuth, url: string): Promise<MetaResult<void>> {
  let res: Response;
  try {
    res = await fetch(`${RUPLOAD_ORIGIN}/${door}/${GRAPH_VERSION}/${id}`, {
      method: 'POST',
      headers: { authorization: `OAuth ${auth.token}`, file_url: url },
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
  } catch (error) {
    return metaFail({ kind: 'unreachable', detail: `Meta could not be asked to fetch the clip: ${error instanceof Error ? oneLine(error.message) : 'request failed'}` });
  }
  return uploadAnswerOf(res);
}

/**
 * A clip into Meta's resumable upload: an address Meta fetches it from, or its bytes in one request, which is asked
 * about at Meta when it is lost and goes on from what Meta holds, the clip read again (`sendResumable`). Bytes past
 * what one request may carry are refused before any leaves: such a clip goes as an address (`metaSourceFor`). A clip
 * that will not be sent is let go.
 */
export async function uploadClip(door: UploadDoor, id: string, auth: MetaAuth, source: MetaSource, timing: UploadTiming = UPLOAD_TIMING): Promise<MetaResult<void>> {
  if (!GRAPH_ID.test(id)) {
    await releaseSource(source);
    return metaFail({ kind: 'malformed', detail: 'Meta gave an upload id that is not one.' });
  }
  if (source.kind === 'address') return postAddress(door, id, auth, source.url);
  const { clip, reopen } = source;
  if (clip.length > REQUEST_BYTES_MAX) {
    await release(clip);
    return metaFail({ kind: 'malformed', detail: `A clip of ${clip.length} bytes goes to Meta as an address: no request may carry more than ${REQUEST_BYTES_MAX}.` });
  }
  return sendResumable(clip, (part, from) => postBytes(door, id, auth, clip.length, part, from, timing), reopen);
}

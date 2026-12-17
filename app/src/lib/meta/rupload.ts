import 'server-only';

import { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';
import { endedAfter, release, sendResumable, sized, type ClipBytes, type Reopen, type StretchAnswer } from '@/lib/publishing/clip-bytes';
import { platformLogLine } from '@/lib/publishing/platform-error';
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
  type MetaError,
  type MetaResult,
} from './graph';

/**
 * ── A clip's bytes into Meta's resumable upload (`rupload.facebook.com`) ─────
 *
 * The one door every Meta video goes through (`reels.ts`, `stories.ts`): a Facebook video's (`video-upload`) and an
 * Instagram container's (`ig-api-upload`). The bytes come from the engine as a stream and go on as one, never held
 * whole: in one request when they fit in one; past that, in requests cut once their stretch has left, each going on
 * from what Meta holds (BUG-61). Nothing here hands out a URL.
 */

const RUPLOAD_ORIGIN = 'https://rupload.facebook.com';
/** How long one request of a clip's upload may take: up to 95 MiB at a slow link, never an hour. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

/** Meta's two doors of its resumable upload: a Facebook video's, and an Instagram container's. */
export type UploadDoor = 'video-upload' | 'ig-api-upload';

/**
 * How an upload past one request waits on Meta: `drainMs` for a stretch's last bytes to reach Meta before its request
 * is cut, then a read of what Meta holds after each of `readWaitsMs`, until it holds the stretch.
 */
export type UploadTiming = { readonly drainMs: number; readonly readWaitsMs: readonly number[] };
const UPLOAD_TIMING: UploadTiming = { drainMs: 2_000, readWaitsMs: [3_000, 5_000, 10_000] };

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

/** Refusals of a request after which Meta is asked what it holds: of its file (`debug_info`), or in a shape not read. */
const FILE_REFUSALS: ReadonlySet<MetaError['kind']> = new Set(['rejected', 'malformed']);

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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

/** One request of an upload: where it went, and the stretch of the clip it ran over. */
type Request = { readonly door: UploadDoor; readonly id: string; readonly auth: MetaAuth; readonly total: number; readonly from: number; readonly end: number };

/**
 * What Meta holds after a request that stopped short of the clip (cut once its stretch had left, or refused for its
 * file): read after each wait until it holds the stretch, as Meta's pages describe resuming an upload from the count
 * they show (read 2026-12-17). A request that moved Meta no further stops the upload, in words that say what Meta holds.
 */
async function heldAfter(request: Request, timing: UploadTiming, refusal: MetaError | null): Promise<StretchAnswer<void>> {
  let held: Held = { bytes: 0, phase: 'unread' };
  for (const wait of timing.readWaitsMs) {
    await pause(wait);
    const read = await HELD_AT_META[request.door](request.id, request.auth);
    if (!read.ok) return { kind: 'failed', error: read.error };
    held = read.value;
    if (held.bytes >= request.end) break;
  }
  if (held.bytes > request.from) return { kind: 'kept', kept: held.bytes };
  const why = refusal ? `Meta answered ${platformLogLine(refusal)}` : 'it was cut once its stretch had left';
  const carried = request.end - request.from;
  return {
    kind: 'failed',
    error: {
      kind: 'malformed',
      detail: `Meta holds ${held.bytes} of ${request.total} bytes (uploading phase ${held.phase}) after a request from byte ${request.from} that carried ${carried}; ${why}.`,
    },
  };
}

/**
 * One request into Meta's resumable upload, from its first byte (`offset`) to the clip's end (`file_size`), as Meta's
 * pages show every request: one that ends short of the file is refused (`PartialRequestError`), and on 2026-12-17 one
 * of 99,614,720 bytes left nothing to go on from (BUG-61). A request that would carry more than one may is cut once its
 * stretch has left, as a network would cut it, and Meta is asked what it holds; the next request goes on from there.
 */
async function postStretch(door: UploadDoor, id: string, auth: MetaAuth, total: number, stretch: ClipBytes, from: number, timing: UploadTiming): Promise<StretchAnswer<void>> {
  const end = from + stretch.length;
  const last = end === total;
  const request: Request = { door, id, auth, total, from, end };
  let res: Response;
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: { authorization: `OAuth ${auth.token}`, offset: String(from), file_size: String(total), 'content-type': 'application/octet-stream' },
      body: sized(last ? stretch : endedAfter(stretch, total - from, timing.drainMs)),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      duplex: 'half',
    };
    res = await fetch(`${RUPLOAD_ORIGIN}/${door}/${GRAPH_VERSION}/${id}`, init);
  } catch (error) {
    if (!last) return heldAfter(request, timing, null);
    return { kind: 'failed', error: { kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' } };
  }
  const answer = await uploadAnswerOf(res);
  if (last) return answer.ok ? { kind: 'done', value: undefined } : { kind: 'failed', error: answer.error };
  if (answer.ok) return { kind: 'failed', error: { kind: 'malformed', detail: `Meta said the upload was whole at byte ${end} of ${total}.` } };
  if (!FILE_REFUSALS.has(answer.error.kind)) return { kind: 'failed', error: answer.error };
  return heldAfter(request, timing, answer.error);
}

/**
 * A clip's bytes into Meta's resumable upload: in one request when they fit in one, as Meta's pages show it, and
 * otherwise in requests cut once their stretch has left, each going on from what Meta holds, the clip read again
 * (`reopen`) when Meta holds less than a request carried (`sendResumable`, BUG-61). A clip that will not be sent is
 * let go.
 */
export async function uploadClip(door: UploadDoor, id: string, auth: MetaAuth, clip: ClipBytes, reopen: Reopen, timing: UploadTiming = UPLOAD_TIMING): Promise<MetaResult<void>> {
  if (!GRAPH_ID.test(id)) {
    await release(clip);
    return metaFail({ kind: 'malformed', detail: 'Meta gave an upload id that is not one.' });
  }
  return sendResumable(clip, (stretch, from) => postStretch(door, id, auth, clip.length, stretch, from, timing), reopen);
}

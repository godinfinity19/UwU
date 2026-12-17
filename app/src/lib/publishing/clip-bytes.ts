/**
 * ── A clip's bytes on their way from the engine to a platform (ADR-108, ADR-118) ──
 *
 * A clip is streamed from the engine's clip door straight into a platform's upload, never held whole and never
 * through a public address. Each upload declares the clip's length, so the stream is sent at exactly that length,
 * and no request carries more than `REQUEST_BYTES_MAX` of it (BUG-61, ADR-171).
 */

import { oneLine } from '@/lib/text';

import { platformFail, platformOk, type PlatformError, type PlatformResult } from './platform-error';

/** A clip's bytes as the engine streams them, and their length, which the upload must declare. */
export type ClipBytes = { readonly body: ReadableStream<Uint8Array>; readonly length: number };

/** The clip's stream ended before the length it declared: the engine's fault, never the network's. */
export class ClipEndedEarly extends Error {
  constructor() {
    super('The clip ended before its declared length.');
    this.name = 'ClipEndedEarly';
  }
}

/** Why sending a clip in parts stopped, in the shared kinds: a clip shorter than it declared is malformed, anything else the network's. */
export function partsFailure(error: unknown): PlatformError {
  const detail = error instanceof Error ? oneLine(error.message) : 'upload failed';
  return error instanceof ClipEndedEarly ? { kind: 'malformed', detail } : { kind: 'unreachable', detail };
}

type FixedLengthStreamConstructor = new (length: number) => TransformStream<Uint8Array, Uint8Array>;

/** A stream sent at exactly `length`: a Worker sends a stream with a Content-Length only through `FixedLengthStream`. */
function fixedLength(stream: ReadableStream<Uint8Array>, length: number): ReadableStream<Uint8Array> {
  const Fixed = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  return Fixed ? stream.pipeThrough(new Fixed(length)) : stream;
}

/** The clip as a body of exactly its length. */
export function sized(clip: ClipBytes): ReadableStream<Uint8Array> {
  return fixedLength(clip.body, clip.length);
}

/**
 * The most one request to a platform carries (BUG-61, ADR-171). Cloudflare cuts a request a Worker sends once its body
 * passes about 100 MiB (its limits page names 100 MiB for a Durable Object's and a Container's): every Instagram and
 * YouTube upload of a clip of 133 MB and more was cut 10 to 17 seconds in, every one under 100 MB went. 95 MiB is under
 * the limit read as 100 MB or as 100 MiB, past the largest clip measured going up in one request (97,532,966 bytes on
 * 2026-12-05), so a clip that went in one still does, and a whole number of the 256 KiB steps Google takes a stretch in.
 */
export const REQUEST_BYTES_MAX = 95 * 1024 * 1024;

/** What a platform answered for a stretch of the clip: it holds the clip's first `kept` bytes, it has the whole clip and answered, or it refused. */
export type StretchAnswer<T> =
  | { readonly kind: 'kept'; readonly kept: number }
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly error: PlatformError };

/** One stretch sent: its bytes as a clip of their own, streamed at their length, and the byte of the whole clip it starts at. */
export type StretchSender<T> = (stretch: ClipBytes, from: number) => Promise<StretchAnswer<T>>;

/** The clip opened again from its first byte, for a send that goes on from what a platform holds; null when it cannot be. */
export type Reopen = () => Promise<ClipBytes | null>;

/** How many sends past its stretches one upload may take, each going on from what the platform holds. */
const RESUMES_MAX = 3;

/** A request ended on purpose once the stretch it carried had left, so the platform is asked what it holds (BUG-61). */
export class StretchEnded extends Error {
  constructor() {
    super('The request was ended once its stretch had left.');
    this.name = 'StretchEnded';
  }
}

/**
 * A request's body declared as `declared` bytes that carries only `stretch`: once the stretch has left and had
 * `drainMs` to reach the platform, the body fails, which ends the request as a cut network would. For an upload that
 * refuses a request ending before the file does and resumes one that was cut (Meta's, BUG-61).
 */
export function endedAfter(stretch: ClipBytes, declared: number, drainMs: number): ClipBytes {
  const reader = stretch.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const read = await reader.read();
      if (!read.done) {
        controller.enqueue(read.value);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, drainMs));
      controller.error(new StretchEnded());
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { body, length: declared };
}

/**
 * The clip read a stretch at a time: `next` is a stream of the clip's next bytes, read from the engine as the platform
 * reads it and never held, the bytes read past its end kept for the stretch after it. `failure` is what the engine's
 * stream failed with, once it has: the engine's fault, not the platform's, whatever the request it was under met.
 */
function stretchReader(clip: ClipBytes) {
  const reader = clip.body.getReader();
  let over: Uint8Array | null = null;
  let endedEarly = false;
  let failure: string | null = null;
  const readNext = async (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    try {
      return await reader.read();
    } catch (error) {
      failure ??= error instanceof Error ? oneLine(error.message) : 'the stream failed';
      throw error;
    }
  };
  return {
    next(size: number): { readonly stretch: ClipBytes; readonly unread: () => number } {
      let left = size;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          let piece = over;
          over = null;
          if (!piece) {
            const read = await readNext();
            if (read.done) {
              endedEarly = true;
              controller.error(new ClipEndedEarly());
              return;
            }
            piece = read.value;
          }
          if (piece.byteLength > left) {
            over = piece.subarray(left);
            piece = piece.subarray(0, left);
          }
          left -= piece.byteLength;
          controller.enqueue(piece);
          if (left === 0) controller.close();
        },
      });
      return { stretch: { body, length: size }, unread: () => left };
    },
    endedEarly: () => endedEarly,
    failure: () => failure,
    close: () => reader.cancel().catch(() => undefined),
  };
}

type StretchReader = ReturnType<typeof stretchReader>;

/** Where a send stood when it failed: which request, from which byte, how much of its stretch the engine had handed over, and for how long it ran. */
function whereSent(sends: number, from: number, size: number, unread: number, sentAt: number): string {
  const seconds = ((Date.now() - sentAt) / 1000).toFixed(1);
  return `request ${sends} from byte ${from}: ${size - unread} of its ${size} bytes read from the engine in ${seconds} s`;
}

/**
 * A send's failure in words that say where it happened (BUG-61, a bare `unreachable` hid it): the engine's stream when
 * it is what failed, whatever the request under it met; otherwise the platform's, a request lost on the way with where
 * it was lost. A platform's own refusal is its own words, untouched.
 */
function sendFailure(error: PlatformError, engineFailure: string | null, at: number, where: string): PlatformError {
  if (engineFailure !== null) return { kind: 'unreachable', detail: `The clip’s stream from the engine failed at byte ${at}: ${engineFailure} (${where})` };
  return error.kind === 'unreachable' ? { ...error, detail: `${error.detail} (${where})` } : error;
}

/** Why a platform's word that it holds the clip's first `kept` bytes cannot be gone on from, or null when it can. */
function keptProblem(kept: number, end: number, total: number, unread: number): string | null {
  if (unread > 0) return `The platform answered before it had read the last ${unread} bytes it was sent.`;
  if (kept !== end) return `The platform holds ${kept} of the ${end} bytes sent.`;
  if (end === total) return 'The platform holds the whole clip but did not say it was finished.';
  return null;
}

/**
 * The clip opened again and read up to byte `at`, the bytes before it dropped on the way (the engine's door has no
 * ranges): an upload that goes on from what the platform holds. A clip that comes back another length is let go, and
 * one that ends before `at` is the engine's fault.
 */
async function readAgainTo(reopen: Reopen, total: number, at: number): Promise<PlatformResult<StretchReader>> {
  const again = await reopen();
  if (!again) return platformFail({ kind: 'unreachable', detail: `The clip could not be opened again at byte ${at} of ${total}.` });
  if (again.length !== total) {
    await release(again);
    return platformFail({ kind: 'malformed', detail: 'The clip changed length between two sends.' });
  }
  const stretches = stretchReader(again);
  const skipped = stretches.next(at).stretch.body.getReader();
  try {
    for (;;) {
      const { done } = await skipped.read();
      if (done) return platformOk(stretches);
    }
  } catch {
    await stretches.close();
    return platformFail({ kind: 'malformed', detail: new ClipEndedEarly().message });
  }
}

/**
 * A clip sent to a resumable upload in stretches of at most `REQUEST_BYTES_MAX`, each streamed and never held, each
 * sent only once the platform holds every byte before it: a clip that fits goes as one stretch, in one request, as it
 * always went. `send` is handed each stretch and the byte it starts at, and says what the platform answered. When the
 * platform holds part of a stretch (a request that was cut) and the clip can be opened again (`reopen`), it is read
 * again to there and the upload goes on from it, a few sends at most. A clip that ends before its declared length is
 * the engine's fault, whatever the send made of it, and so is a stream that fails under a request; a request lost on
 * the way says which it was and how far it got. The engine's stream is let go of however the upload ends.
 */
export async function sendResumable<T>(clip: ClipBytes, send: StretchSender<T>, reopen?: Reopen): Promise<PlatformResult<T>> {
  if (clip.length <= 0) {
    await release(clip);
    return platformFail({ kind: 'malformed', detail: 'The clip has no bytes to send.' });
  }
  const total = clip.length;
  const sendsMax = Math.ceil(total / REQUEST_BYTES_MAX) + RESUMES_MAX;
  let stretches = stretchReader(clip);
  try {
    for (let from = 0, sends = 1; ; sends += 1) {
      const size = Math.min(REQUEST_BYTES_MAX, total - from);
      const { stretch, unread } = stretches.next(size);
      const sentAt = Date.now();
      const answer = await send(stretch, from);
      if (stretches.endedEarly()) return platformFail({ kind: 'malformed', detail: new ClipEndedEarly().message });
      const failedWith = (error: PlatformError): PlatformResult<T> =>
        platformFail(sendFailure(error, stretches.failure(), from + size - unread(), whereSent(sends, from, size, unread(), sentAt)));
      if (answer.kind === 'failed') return failedWith(answer.error);
      const end = from + size;
      if (answer.kind === 'done') {
        return end === total ? platformOk(answer.value) : platformFail({ kind: 'malformed', detail: `The platform said it had the clip at byte ${end} of ${total}.` });
      }
      const problem = keptProblem(answer.kept, end, total, unread());
      if (problem === null) {
        from = end;
        continue;
      }
      const movedOn = answer.kept > from && answer.kept < end;
      if (!reopen || !movedOn || sends >= sendsMax) return failedWith({ kind: 'malformed', detail: problem });
      // the engine's first read is let go before a second is opened, so the engine serves one at a time
      await stretches.close();
      const again = await readAgainTo(reopen, total, answer.kept);
      if (!again.ok) return platformFail(again.error);
      stretches = again.value;
      from = answer.kept;
    }
  } finally {
    await stretches.close();
  }
}

/** A form field's name or value as one may be written in a multipart head: no quote, no line break. */
const FORM_SAFE = /^[^"\r\n]*$/;

/**
 * A multipart form whose last field is the clip, streamed at its declared length and never held whole: an upload
 * that takes the file in a form (Pinterest's, into S3) and refuses a body sent in chunks. Null when a field could not
 * be written into the form's head as it is.
 */
export function clipForm(
  fields: Readonly<Record<string, string>>,
  clip: ClipBytes,
  fileName: string,
): { readonly body: ReadableStream<Uint8Array>; readonly type: string } | null {
  const entries = Object.entries(fields);
  if (![...entries.flat(), fileName].every((part) => FORM_SAFE.test(part))) return null;
  const boundary = `uwu-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const head = encoder.encode(
    entries.map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('') +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: video/mp4\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
  const reader = clip.body.getReader();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(head);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.enqueue(tail);
        controller.close();
        return;
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { body: fixedLength(stream, head.byteLength + clip.length + tail.byteLength), type: `multipart/form-data; boundary=${boundary}` };
}

/** Bytes as Base64, a slice at a time (one call with every byte as an argument overflows the stack past ~100 KB). */
export function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** A clip that will not be sent is let go, so the engine's read of it ends now and not at its timeout. */
export async function release(clip: ClipBytes): Promise<void> {
  await clip.body.cancel().catch(() => undefined);
}

/**
 * The clip from byte `offset` on, read again from its start and the bytes before `offset` let pass unsent: an upload
 * resumed where the platform stopped (Vimeo's tus). The engine's door has no ranges, so the bytes already sent are
 * read once more and dropped on the way.
 */
export function fromOffset(clip: ClipBytes, offset: number): ClipBytes {
  let skipped = 0;
  const drop = new TransformStream<Uint8Array, Uint8Array>({
    transform(piece, controller) {
      const left = offset - skipped;
      if (left <= 0) return controller.enqueue(piece);
      skipped += Math.min(left, piece.byteLength);
      if (piece.byteLength > left) controller.enqueue(piece.subarray(left));
    },
  });
  return { body: clip.body.pipeThrough(drop), length: clip.length - offset };
}

/** Exactly `size` bytes from the pieces read so far, and the pieces left over after them (an upload sent in parts). */
export function takeBytes(held: readonly Uint8Array[], size: number): { readonly chunk: Uint8Array; readonly rest: Uint8Array[] } {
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

/** A clip read a part at a time: `read` hands out the next `size` bytes, `close` lets the engine's stream go. */
export type PartReader = { readonly read: (size: number) => Promise<Uint8Array>; readonly close: () => Promise<void> };

/**
 * The clip read a part at a time, each part's size named when it is read, never more than one part held: an upload
 * whose platform names each next part (a Page video's windows at Meta, PRD-37). `read` throws `ClipEndedEarly` when
 * the clip ends before a part is whole.
 */
export function partReader(clip: ClipBytes): PartReader {
  const reader = clip.body.getReader();
  let held: Uint8Array[] = [];
  let heldBytes = 0;
  return {
    read: async (size) => {
      while (heldBytes < size) {
        const { done, value } = await reader.read();
        if (done) break;
        held.push(value);
        heldBytes += value.byteLength;
      }
      if (heldBytes < size) throw new ClipEndedEarly();
      const { chunk, rest } = takeBytes(held, size);
      held = rest;
      heldBytes -= size;
      return chunk;
    },
    close: () => reader.cancel().catch(() => undefined),
  };
}

/**
 * The clip read a part at a time, each of the sizes given, never more than one part held: an upload sent in parts
 * (TikTok's chunks, Snap's encrypted parts). Ends with an error when the clip ends before its declared length.
 */
export async function* partsOf(clip: ClipBytes, sizes: readonly number[]): AsyncGenerator<Uint8Array> {
  const parts = partReader(clip);
  try {
    for (const size of sizes) yield await parts.read(size);
  } finally {
    await parts.close();
  }
}

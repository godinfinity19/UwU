/**
 * ── A clip's bytes on their way from the engine to a platform (ADR-108, ADR-118) ──
 *
 * A clip is streamed from the engine's clip door straight into a platform's upload, never held whole and never
 * through a public address. Each upload declares the clip's length, so the stream is sent at exactly that length.
 */

import { oneLine } from '@/lib/text';

import type { PlatformError } from './platform-error';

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

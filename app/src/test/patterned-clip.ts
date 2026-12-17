import type { ClipBytes } from '@/lib/publishing/clip-bytes';

/**
 * A clip for the upload tests (BUG-61): every byte is its place in the clip modulo 251, so a test checks any byte
 * against `byteAt` alone, and the stream comes in pieces of 1 MiB that are views of one buffer, so a clip past 100 MiB
 * costs nothing to make. `endsAt` cuts the stream short of the length the clip declares, as an engine might, and
 * `failsAt` makes it fail there instead, as an engine's connection would (`ENGINE_LOST`).
 */

const MIB = 1024 * 1024;
const CYCLE = 251;
const PATTERN = Uint8Array.from({ length: MIB + CYCLE }, (_, place) => place % CYCLE);

/** What a patterned clip's stream fails with at `failsAt`. */
export const ENGINE_LOST = 'upstream connection reset';

/** The byte a patterned clip holds at `place`. */
export const byteAt = (place: number): number => place % CYCLE;

export function patternedClip(length: number, options: { readonly endsAt?: number; readonly failsAt?: number; readonly cancel?: () => void } = {}): ClipBytes {
  const endsAt = options.endsAt ?? length;
  const failsAt = options.failsAt ?? null;
  // a length that is not a count would stream empty pieces for ever and hang the run instead of failing it
  if (![length, endsAt].every((count) => Number.isSafeInteger(count) && count >= 0)) throw new Error(`A clip of ${length} bytes is not one.`);
  let at = 0;
  return {
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        if (failsAt !== null && at >= failsAt) {
          controller.error(new TypeError(ENGINE_LOST));
          return;
        }
        const size = Math.min(MIB, endsAt - at, failsAt === null ? MIB : failsAt - at);
        if (size <= 0) {
          controller.close();
          return;
        }
        controller.enqueue(PATTERN.subarray(at % CYCLE, (at % CYCLE) + size));
        at += size;
      },
      cancel: options.cancel,
    }),
    length,
  };
}

/** A body read to its end as a platform reads it: how many bytes it held, and its first and last. */
export type Drained = { readonly bytes: number; readonly first: number | undefined; readonly last: number | undefined };

/** Reads a request's body to its end; a body that is not a stream (a form, words) counts as none. */
export async function drained(body: unknown): Promise<Drained> {
  if (!(body instanceof ReadableStream)) return { bytes: 0, first: undefined, last: undefined };
  const reader = (body as ReadableStream<Uint8Array>).getReader();
  let bytes = 0;
  let first: number | undefined;
  let last: number | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { bytes, first, last };
    if (value.byteLength === 0) continue;
    first ??= value[0];
    last = value[value.byteLength - 1];
    bytes += value.byteLength;
  }
}

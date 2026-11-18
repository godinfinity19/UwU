/**
 * ── A clip's bytes on their way from the engine to a platform (ADR-108, ADR-118) ──
 *
 * A clip is streamed from the engine's clip door straight into a platform's upload, never held whole and never
 * through a public address. Each upload declares the clip's length, so the stream is sent at exactly that length.
 */

/** A clip's bytes as the engine streams them, and their length, which the upload must declare. */
export type ClipBytes = { readonly body: ReadableStream<Uint8Array>; readonly length: number };

type FixedLengthStreamConstructor = new (length: number) => TransformStream<Uint8Array, Uint8Array>;

/** The clip as a body of exactly its length: a Worker sends a stream with a Content-Length only through `FixedLengthStream`. */
export function sized(clip: ClipBytes): ReadableStream<Uint8Array> {
  const Fixed = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  return Fixed ? clip.body.pipeThrough(new Fixed(clip.length)) : clip.body;
}

/** A clip that will not be sent is let go, so the engine's read of it ends now and not at its timeout. */
export async function release(clip: ClipBytes): Promise<void> {
  await clip.body.cancel().catch(() => undefined);
}

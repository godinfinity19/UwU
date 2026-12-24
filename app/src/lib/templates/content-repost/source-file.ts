/**
 * ── A YouTube video's own file, as it is sent to its run (ADR-173, YT-4) ─────
 *
 * The owner adds the file once the run has started, and it goes in stretches, one after another, from the page to
 * the Worker (`app/api/clips/[run]/source`), the engine's door and the media service (`uwu_media/intake.py`), which
 * writes each stretch once, right after the bytes before it. An upload that was cut asks the run how much came in
 * and goes on from there. Pure and client-safe: the page plans its stretches with it, and the route checks them.
 */

/**
 * The most one stretch carries: the media service's own `STRETCH_MAX_BYTES` (`source-file.test.ts` holds the two
 * together). It passes the engine's webhook whole under n8n's default limit of 16 MiB on a request.
 */
export const STRETCH_MAX_BYTES = 8 * 1024 * 1024;

/** A size no video file reaches: the media service's `FILE_MAX_BYTES`. The server's disk is the real limit. */
export const FILE_MAX_BYTES = 2 ** 40;

/** How much of a run's file has come in. */
export type SourceReceived = { readonly received: number; readonly total: number; readonly complete: boolean };

/** One stretch: where it starts and how many bytes it carries. */
export type Stretch = { readonly offset: number; readonly length: number };

const isWhole = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= low && value <= high;

/** Whether a stretch can be one of a file of `total` bytes: a size a file can have, a length it can carry, inside it. */
export function isStretchOf(total: unknown, offset: unknown, length: unknown): boolean {
  return isWhole(total, 1, FILE_MAX_BYTES) && isWhole(length, 1, STRETCH_MAX_BYTES) && isWhole(offset, 0, total - length);
}

/** The stretch to send next for a file of `total` bytes with `received` of them in, or null once it is all in. */
export function nextStretch(total: number, received: number): Stretch | null {
  if (received >= total) return null;
  return { offset: received, length: Math.min(STRETCH_MAX_BYTES, total - received) };
}

/** What can be sent or measured a piece at a time: a file of the person's, or a video inside an archive of theirs. */
export type ByteSource = { readonly size: number; readonly slice: (from: number, to: number) => Blob | Promise<Blob> };

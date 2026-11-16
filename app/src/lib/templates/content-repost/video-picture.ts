import 'server-only';

import { readCappedBytes } from '@/lib/net/capped-body';

/**
 * ── A video's public picture (ADR-114 #10) ──────────────────────────────────
 *
 * The library shows a video by the picture its platform publishes for it. The
 * control plane reads that picture, from the address built out of the video's
 * id, and hands it to the page: the visitor's browser never talks to the
 * video's platform, and nothing typed into a page can name an address.
 *
 * One request, four seconds, no second try. What comes back is handed on only
 * when it is a small JPEG by its own first bytes, so this origin never serves
 * a page, a script or a large file under a picture's name.
 */

const PICTURES = 'https://i.ytimg.com/vi/';
/** The middle size: 320 by 180, the video's own shape (the platform's default size is 4:3, with bars). */
const SIZE = 'mqdefault.jpg';
const TIMEOUT_MS = 4_000;
/** A picture of this size is ten to thirty kilobytes; past this it is not one. */
export const MAX_PICTURE_BYTES = 200_000;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** How every JPEG file begins. */
const JPEG_START = [0xff, 0xd8, 0xff] as const;

const isJpeg = (bytes: Uint8Array): boolean => JPEG_START.every((byte, i) => bytes[i] === byte);

/** The bytes of a public YouTube video's picture, or null whenever a small JPEG could not be read. Never throws. */
export async function fetchVideoPicture(videoId: string, fetcher: typeof fetch = fetch): Promise<Uint8Array | null> {
  if (!VIDEO_ID.test(videoId)) return null;

  let res: Response;
  try {
    res = await fetcher(`${PICTURES}${videoId}/${SIZE}`, { headers: { accept: 'image/jpeg' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return null;
  }
  const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (!res.ok || type !== 'image/jpeg') {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const bytes = await readCappedBytes(res, MAX_PICTURE_BYTES);
  return bytes && isJpeg(bytes) ? bytes : null;
}

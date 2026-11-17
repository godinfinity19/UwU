import 'server-only';

import { z } from 'zod';

import { FACEBOOK } from '@/lib/publishing/options/limits';

import { graphMultipart, metaFail, metaOk, type MetaAuth, type MetaResult } from './graph';

/**
 * ── A Facebook Reel's cover ─────────────────────────────────────────────────
 *
 * The Video Thumbnails edge (Graph API v27.0): `POST /{video_id}/thumbnails` with the image as `source` and
 * `is_preferred=true`, on a video a Page holds, with `pages_read_user_content` and `pages_manage_engagement`
 * (ADR-117). The image is the page's own (a frame of the clip, or one the person picked, made a JPEG on the
 * page), checked here by its first bytes before anything is sent.
 */

const NUMERIC_ID = /^[0-9]{1,30}$/;
const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean => signature.every((byte, i) => bytes[i] === byte);

/** An image's type by its first bytes: a JPEG or a PNG, the two a cover may be, or null for anything else. */
export function imageTypeOf(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (startsWith(bytes, JPEG)) return 'image/jpeg';
  if (startsWith(bytes, PNG)) return 'image/png';
  return null;
}

const coverAnswer = z.object({ success: z.boolean().optional(), id: z.union([z.string(), z.number()]).optional() });

/** The image as a Reel's preferred cover. Refused here, with nothing sent, when it is not an image or too large. */
export async function setReelCover(videoId: string, image: Uint8Array, auth: MetaAuth): Promise<MetaResult<void>> {
  if (!NUMERIC_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const type = imageTypeOf(image);
  if (!type) return metaFail({ kind: 'malformed', detail: 'A cover was not a JPEG or a PNG.' });
  if (image.byteLength > FACEBOOK.coverMaxBytes) return metaFail({ kind: 'malformed', detail: 'A cover was larger than 10 MB.' });
  const sent = await graphMultipart(
    {
      path: `/${videoId}/thumbnails`,
      fields: { is_preferred: 'true' },
      file: { field: 'source', name: type === 'image/png' ? 'cover.png' : 'cover.jpg', type, bytes: image },
      auth,
    },
    coverAnswer,
  );
  return sent.ok ? metaOk(undefined) : sent;
}

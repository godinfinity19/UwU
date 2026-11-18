import 'server-only';

import { z } from 'zod';

import { imageTypeOf } from '@/lib/publishing/images';
import { FACEBOOK } from '@/lib/publishing/options/limits';

import { GRAPH_ID, graphMultipart, metaFail, metaOk, type MetaAuth, type MetaResult } from './graph';

/**
 * ── A Facebook Reel's cover ─────────────────────────────────────────────────
 *
 * The Video Thumbnails edge (Graph API v27.0): `POST /{video_id}/thumbnails` with the image as `source` and
 * `is_preferred=true`, on a video a Page holds, with `pages_read_user_content` and `pages_manage_engagement`
 * (ADR-117). The image is the page's own (a frame of the clip, or one the person picked, made a JPEG on the
 * page), checked here by its first bytes before anything is sent.
 */

const coverAnswer = z.object({ success: z.boolean().optional(), id: z.union([z.string(), z.number()]).optional() });

/** The image as a Reel's preferred cover. Refused here, with nothing sent, when it is not an image or too large. */
export async function setReelCover(videoId: string, image: Uint8Array, auth: MetaAuth): Promise<MetaResult<void>> {
  if (!GRAPH_ID.test(videoId)) return metaFail({ kind: 'malformed', detail: 'A video id was not one.' });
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

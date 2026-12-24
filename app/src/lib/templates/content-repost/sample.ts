import { z } from 'zod';

import { VIDEO_ID } from '@/lib/youtube/ids';

/**
 * ── The sample a workspace can start on ─────────────────────────────────────
 *
 * A video of the organisation's own channel whose file its media server holds already, so a first run needs no
 * upload. It is kept in the install's `config` (`workflow_installs`, migration `0016`) by whoever put the file on the
 * server: no code writes it. Read whole or not at all, and it is a claim like any other: a start asks YouTube whose
 * video it is and holds the file to it (`startFromVideo`). Pure and client-safe.
 */
export const sampleSchema = z.object({
  videoId: z.string().regex(VIDEO_ID),
  /** the organisation's YouTube account the video is on */
  accountId: z.guid(),
  fileName: z.string().min(1).max(200),
  fileSizeBytes: z.number().int().positive(),
  durationMs: z.number().int().positive().nullable(),
});
export type Sample = z.infer<typeof sampleSchema>;

const configSchema = z.object({ sample: sampleSchema });

/** The sample an install's config keeps, or null when it keeps none that can be read whole. */
export function sampleOf(config: unknown): Sample | null {
  const read = configSchema.safeParse(config);
  return read.success ? read.data.sample : null;
}

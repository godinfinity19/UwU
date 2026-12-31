import 'server-only';

import { z } from 'zod';

import { CLIPS_PER_RUN_MAX } from '@/lib/templates/content-repost/limits';

/**
 * ── A clip's caption lines, as two shapes of the gateway carry them ─────────
 *
 * The media service writes them (`uwu_media/kinds/clips.py`): the clip's number, its length and its numbered lines on
 * the clip's own clock. The hook is written from them (`hook.ts`), and their spelling is put right (`spelling.ts`).
 */

const LINES_TEXT_MAX = 256 * 1024;
/** Far more caption lines than four minutes hold. */
const LINES_MAX = 600;
const LINE_TEXT_MAX = 400;

const linesShape = z.object({
  n: z.number().int().min(1).max(CLIPS_PER_RUN_MAX),
  seconds: z.number().positive().max(600),
  lines: z
    .array(z.object({ i: z.number().int().min(1), from: z.number().min(0), to: z.number().min(0), text: z.string().max(LINE_TEXT_MAX) }))
    .min(1)
    .max(LINES_MAX),
});
export type ClipLines = z.infer<typeof linesShape>;

/** The lines a request carried, each within its bounds, or null. */
export function linesOf(form: FormData): ClipLines | null {
  const text = form.get('lines');
  if (typeof text !== 'string' || text.length > LINES_TEXT_MAX) return null;
  try {
    return linesShape.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

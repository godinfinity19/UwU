import 'server-only';

import { z } from 'zod';

import { editorFor } from '@/lib/editor/router';
import { writeStoryHook } from '@/lib/editor/story-hook';
import { tellWriterRefused } from '@/lib/editor/telling';
import { CLIPS_PER_RUN_MAX } from '@/lib/templates/content-repost/limits';

import { craftOf, refused, soundOf, type GatewayAnswer } from './answer';
import type { ModelPass } from './pass';

/**
 * ── A clip's hook, the gateway's first shape (ADR-166) ──────────────────────
 *
 * The workflow sends the craft its "Hook craft" node writes with, the clip's sound and its numbered caption lines,
 * which its own nodes fetched from the media service beside it. The writer hears the clip through the hook job every
 * montage shares (`story-hook.ts`), and the answer is the line in the media service's own shape (`hook.line_of`).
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
type ClipLines = z.infer<typeof linesShape>;

type HookAsk = { readonly sound: Uint8Array; readonly craft: string; readonly lines: ClipLines };

/** The sound, the craft and the lines a request carried, each within its bounds, or the word for the first that is not. */
async function readHookAsk(form: FormData): Promise<HookAsk | GatewayAnswer> {
  const sound = await soundOf(form);
  if (!sound) return refused(400, 'sound');
  const craft = craftOf(form);
  if (craft === null) return refused(400, 'craft');
  const text = form.get('lines');
  if (typeof text !== 'string' || text.length > LINES_TEXT_MAX) return refused(400, 'lines');
  let lines: z.ZodSafeParseResult<ClipLines>;
  try {
    lines = linesShape.safeParse(JSON.parse(text));
  } catch {
    return refused(400, 'lines');
  }
  return lines.success ? { sound, craft, lines: lines.data } : refused(400, 'lines');
}

/** One clip's hook, asked for by its run's workflow under a pass the gateway has opened. */
export async function answerHook(form: FormData, pass: ModelPass): Promise<GatewayAnswer> {
  const asked = await readHookAsk(form);
  if ('status' in asked) return asked;

  const model = await editorFor(pass.org);
  if (!model) return refused(503, 'seat');
  const { n, seconds, lines } = asked.lines;
  const written = await writeStoryHook(model, { clip: { sound: asked.sound }, place: { kind: 'clip' }, lines, craft: asked.craft, seconds });
  if (!written.ok) {
    tellWriterRefused(`[engine-model] clip ${n}: the writer did not answer`, written.error);
    return refused(502, 'model');
  }
  const { hook, destination, language, held, peak, usage } = written.value;
  console.warn(`[engine-model] clip ${n}: ${hook === null ? `the plain line (held: ${held ?? 'none'})` : 'a written line'}, ${usage.input} tokens in, ${usage.output} out`);
  return { status: 200, body: { n, hook: hook ?? '', destination, language, held, peak } };
}

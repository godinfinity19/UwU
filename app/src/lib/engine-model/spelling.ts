import 'server-only';

import { correctCaptions } from '@/lib/editor/caption-spelling';
import { editorFor } from '@/lib/editor/router';
import { tellWriterRefused } from '@/lib/editor/telling';

import { refused, soundOf, type GatewayAnswer } from './answer';
import { linesOf } from './lines';
import type { ModelPass } from './pass';

/**
 * ── The spelling of a clip's captions, the gateway's sixth shape (ADR-247) ──
 *
 * The media service asks by itself, a clip at a time, between hearing a run's words and drawing them: the clip's sound
 * and its numbered lines. The answer is the lines a correction changed, whole, and how many it made and refused; a line
 * that is not in it stays as it was heard, and so does every line when there is no answer.
 */
export async function answerSpelling(form: FormData, pass: ModelPass): Promise<GatewayAnswer> {
  const sound = await soundOf(form);
  if (!sound) return refused(400, 'sound');
  const asked = linesOf(form);
  if (!asked) return refused(400, 'lines');

  const model = await editorFor(pass.org);
  if (!model) return refused(503, 'seat');
  const put = await correctCaptions(model, { sound, lines: asked.lines });
  if (!put.ok) {
    tellWriterRefused(`[engine-model] clip ${asked.n}: its captions' spelling was not read`, put.error);
    return refused(502, 'model');
  }
  const { lines, corrected, refused: left, usage } = put.value;
  console.warn(`[engine-model] clip ${asked.n}: ${corrected} caption words put right, ${left} refused, ${usage.input} tokens in, ${usage.output} out`);
  return { status: 200, body: { n: asked.n, lines, corrected, refused: left } };
}

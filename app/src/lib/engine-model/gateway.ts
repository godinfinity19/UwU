import 'server-only';

import { z } from 'zod';

import { editorLogLine } from '@/lib/editor/port';
import { editorFor } from '@/lib/editor/router';
import { writeStoryHook } from '@/lib/editor/story-hook';
import { ENGINE_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

import { openPass, type ModelPass } from './pass';

/**
 * ── The model's gateway for an engine's workflow (ADR-166) ──────────────────
 *
 * The Long to Shorts workflow asks here for each clip's hook while its run is worked: it sends the run's pass, the
 * craft it writes with, the clip's sound and its numbered caption lines, all of which its own nodes hold or fetched
 * from the media service beside it. Anyone can knock, so every address is counted before a body is read
 * (`withinKnocks`). The gateway is the seat and the room: it opens the pass, checks that its engine
 * connection still stands, keeps every run and every organisation to an allowance, asks the editor's model on the
 * platform's own key (ADR-150) through the hook job every montage shares (`story-hook.ts`), and answers with the
 * line in the media service's own shape (`hook.line_of`), or with a refusal in one word. It keeps nothing: the sound
 * and the lines are held for the one answer, and the log keeps no word of the clip.
 */

/** Four minutes of a clip's sound are about a megabyte (`render.HEARD_BITS`); Google takes 20 MB a request inline. */
export const SOUND_MAX_BYTES = 4 * 1024 * 1024;
/** What a request may hold beyond its sound: a pass, a craft and a clip's lines. */
export const BODY_MAX_BYTES = SOUND_MAX_BYTES + 512 * 1024;
export const CRAFT_MAX = 8000;
const LINES_TEXT_MAX = 256 * 1024;
/** Far more caption lines than four minutes hold. */
const LINES_MAX = 600;
const LINE_TEXT_MAX = 400;
/** A run asks once a clip, five clips at most; the rest is room for an owner who runs a step again. */
const PER_PASS: RateLimitPolicy = { limit: 20, windowMs: 3 * 60 * 60 * 1000 };
const PER_ORG: RateLimitPolicy = { limit: 60, windowMs: 60 * 60 * 1000 };
/** What one address may ask in a minute, pass or none: a run asks five at once, and a server may run two. */
const PER_ADDRESS: RateLimitPolicy = { limit: 30, windowMs: 60 * 1000 };

/**
 * The caller's address as the knocks are counted by: `cf-connecting-ip`, which Cloudflare writes and a client
 * cannot, else the last hop of `x-forwarded-for` (the one Cloudflare appended to whatever the client sent), else
 * `local`, off the Worker.
 */
export function callerAddress(headers: Headers): string {
  return headers.get('cf-connecting-ip') ?? (headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local');
}

/**
 * Whether one more request from `address` may be read at all, counted before its body or its pass is: this
 * isolate's window, then the location-wide binding every call to an engine passes (`ENGINE_RATE_LIMITER`).
 */
export function withinKnocks(address: string): Promise<boolean> {
  return withinLimits(`engine-model:address:${address}`, PER_ADDRESS, sharedLimiter(ENGINE_LIMITER));
}

const linesShape = z.object({
  n: z.number().int().min(1).max(9),
  seconds: z.number().positive().max(600),
  lines: z
    .array(z.object({ i: z.number().int().min(1), from: z.number().min(0), to: z.number().min(0), text: z.string().max(LINE_TEXT_MAX) }))
    .min(1)
    .max(LINES_MAX),
});
type ClipLines = z.infer<typeof linesShape>;

export type GatewayAnswer = { readonly status: number; readonly body: Readonly<Record<string, unknown>> };

const refused = (status: number, word: string): GatewayAnswer => ({ status, body: { refused: word } });

/** An Ogg file by its first bytes: every Ogg page opens with `OggS`. */
function isOgg(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 28 && String.fromCharCode(...bytes.subarray(0, 4)) === 'OggS';
}

/** Whether the pass's engine connection still stands in its organisation, and is an n8n engine. */
async function connectionStands(pass: ModelPass): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('engine_connections').select('engine').eq('org_id', pass.org).eq('id', pass.connection).maybeSingle();
  if (error) {
    console.error('[engine-model] the pass\'s connection could not be read:', error.code ?? '', error.message);
    return false;
  }
  return data?.engine === 'n8n';
}

type HookAsk = { readonly sound: Uint8Array; readonly craft: string; readonly lines: ClipLines };

/** The sound, the craft and the lines a request carried, each within its bounds, or the word for the first that is not. */
async function readHookAsk(form: FormData): Promise<HookAsk | GatewayAnswer> {
  const sound = form.get('sound');
  if (!(sound instanceof Blob) || sound.size > SOUND_MAX_BYTES) return refused(400, 'sound');
  const bytes = new Uint8Array(await sound.arrayBuffer());
  if (!isOgg(bytes)) return refused(400, 'sound');
  const craft = form.get('craft') ?? '';
  if (typeof craft !== 'string' || craft.length > CRAFT_MAX) return refused(400, 'craft');
  const text = form.get('lines');
  if (typeof text !== 'string' || text.length > LINES_TEXT_MAX) return refused(400, 'lines');
  let lines: z.ZodSafeParseResult<ClipLines>;
  try {
    lines = linesShape.safeParse(JSON.parse(text));
  } catch {
    return refused(400, 'lines');
  }
  return lines.success ? { sound: bytes, craft, lines: lines.data } : refused(400, 'lines');
}

/** One clip's hook, asked for by its run's workflow. */
export async function answerHookAsk(form: FormData, nowMs: number = Date.now()): Promise<GatewayAnswer> {
  const pass = openPass(form.get('pass'), nowMs);
  if (!pass) return refused(401, 'pass');
  if (!(await withinLimits(`engine-model:pass:${pass.id}`, PER_PASS, undefined))) return refused(429, 'allowance');
  if (!(await withinLimits(`engine-model:org:${pass.org}`, PER_ORG, undefined))) return refused(429, 'allowance');
  if (!(await connectionStands(pass))) return refused(403, 'connection');
  if (form.get('shape') !== 'hook') return refused(400, 'shape');
  const asked = await readHookAsk(form);
  if ('status' in asked) return asked;

  const model = await editorFor(pass.org);
  if (!model) return refused(503, 'seat');
  const { n, seconds, lines } = asked.lines;
  const written = await writeStoryHook(model, { clip: { sound: asked.sound }, place: { kind: 'clip' }, lines, craft: asked.craft, seconds });
  if (!written.ok) {
    console.error(`[engine-model] clip ${n}: the writer did not answer: ${editorLogLine(written.error)}`);
    return refused(502, 'model');
  }
  const { hook, destination, language, held, peak, usage } = written.value;
  console.warn(`[engine-model] clip ${n}:
 ${hook === null ? `the plain line (held: ${held ?? 'none'})` : 'a written line'}, ${usage.input} tokens in, ${usage.output} out`);
  return { status: 200, body: { n, hook: hook ?? '', destination, language, held, peak } };
}

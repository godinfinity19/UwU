import 'server-only';

import { sharedLimiter, UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter';
import { withinAllowance } from '@/lib/guardrails/org-allowance';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

import { refused, SOUND_MAX_BYTES, type GatewayAnswer } from './answer';
import { answerFile } from './file';
import { answerHook } from './hook';
import { openPass, type ModelPass } from './pass';
import { answerSpelling } from './spelling';
import { answerIdea, answerScene, FRAME_MAX_BYTES } from './thumbnail';
import { answerWords } from './words';

/**
 * ── The model's gateway for an engine's workflow (ADR-166, ADR-167) ─────────
 *
 * The Long to Shorts workflow asks here while its run is worked (a sound through the media service beside it,
 * `uwu_media/asking.py`, so that none passes through the engine), in one of four shapes: a clip's hook (`hook.ts`), its
 * thumbnail's idea and its thumbnail's scene (`thumbnail.ts`), a clip at a time, and a chunk's words (`words.ts`), ten
 * minutes of a video on its owner's file at a time. The media service beside it asks in two by itself: where the file
 * Google hands over lies (`file.ts`), and a clip's captions put right in their spelling (`spelling.ts`). Each request
 * carries the run's pass and what the run holds of the clip. Anyone can knock, so every address is counted before a
 * body is read (`withinKnocks`). The gateway is the seat and the room: it opens the pass, keeps every
 * run to an allowance for each shape and every organisation to one for all of them, both counted in the organisation's
 * own room so that no isolate counts apart (`org-allowance.ts`), checks that the pass's engine
 * connection still stands, and asks the editor's model on the platform's own key (ADR-150), answering in JSON or
 * refusing in one word. It keeps nothing, and the log keeps no word of a clip.
 */

/** What a request may hold beyond its sound or its frame: a pass, a sealed idea, a craft and a clip's lines. */
export const BODY_MAX_BYTES = Math.max(SOUND_MAX_BYTES, FRAME_MAX_BYTES) + 512 * 1024;

const PASS_WINDOW_MS = 3 * 60 * 60 * 1000;
/**
 * Every shape's ask, its allowance for one run, the organisation's pool it is counted in, and the job that answers it.
 * A chunk's words have a pool of their own: a video of six hours is thirty-six chunks, and the clips' asks must not wait
 * an hour behind them.
 */
type Shape = {
  readonly perPass: RateLimitPolicy;
  readonly pool: { readonly name: string; readonly perOrg: RateLimitPolicy };
  readonly answer: (form: FormData, pass: ModelPass, nowMs: number) => Promise<GatewayAnswer>;
};
/**
 * A run asks once a clip in each shape, five clips at most (nine for stories); the rest is room for an owner who runs
 * a step again. A thumbnail's two asks cost a painting and more, so they are held closer than a hook.
 */
const HOUR_MS = 60 * 60 * 1000;
const CLIPS_POOL = { name: 'org', perOrg: { limit: 60, windowMs: HOUR_MS } } as const;
/** Two runs of ten hours an hour, each sixty chunks, with room to ask a few again. */
const WORDS_POOL = { name: 'org-words', perOrg: { limit: 240, windowMs: HOUR_MS } } as const;
/** A run's file is asked for once as the run is taken, and five times at most while the answer is lost. */
const FILES_POOL = { name: 'org-files', perOrg: { limit: 60, windowMs: HOUR_MS } } as const;
/** A clip's spelling is asked for once, beside its hook, and never takes the hook's place in the hour. */
const SPELLING_POOL = { name: 'org-spelling', perOrg: { limit: 60, windowMs: HOUR_MS } } as const;
const SHAPES: Readonly<Record<string, Shape>> = {
  hook: { perPass: { limit: 20, windowMs: PASS_WINDOW_MS }, pool: CLIPS_POOL, answer: answerHook },
  idea: { perPass: { limit: 12, windowMs: PASS_WINDOW_MS }, pool: CLIPS_POOL, answer: answerIdea },
  scene: { perPass: { limit: 12, windowMs: PASS_WINDOW_MS }, pool: CLIPS_POOL, answer: answerScene },
  // eighty chunks are a video of over thirteen hours, with room to ask a few again
  words: { perPass: { limit: 80, windowMs: PASS_WINDOW_MS }, pool: WORDS_POOL, answer: (form, pass) => answerWords(form, pass) },
  spelling: { perPass: { limit: 20, windowMs: PASS_WINDOW_MS }, pool: SPELLING_POOL, answer: answerSpelling },
  file: { perPass: { limit: 10, windowMs: PASS_WINDOW_MS }, pool: FILES_POOL, answer: answerFile },
};
/**
 * What one address may ask in a minute, pass or none. A run sends all its chunks at the same moment, thirty-six for six
 * hours of video, and one server may run two; the workflow asks for none of them again by itself (ISSUES BUG-96), so a
 * chunk turned away here is a run that failed.
 */
export const KNOCKS_A_MINUTE = 120;
const PER_ADDRESS: RateLimitPolicy = { limit: KNOCKS_A_MINUTE, windowMs: 60 * 1000 };

/**
 * Whether one more request from `address` (`lib/net/caller-address.ts`) may be read at all, counted before its body
 * or its pass is: this isolate's window, then the location-wide counter that allows as many (`UPLOAD_RATE_LIMITER`).
 */
export function withinKnocks(address: string): Promise<boolean> {
  return withinLimits(`engine-model:address:${address}`, PER_ADDRESS, sharedLimiter(UPLOAD_LIMITER));
}

/** Whether the pass's engine connection still stands in its organisation, and is an n8n engine. */
async function connectionStands(pass: ModelPass): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('engine_connections').select('engine').eq('org_id', pass.org).eq('id', pass.connection).maybeSingle();
  if (error) {
    console.warn('[engine-model] the pass\'s connection could not be read:', error.code ?? '', error.message);
    return false;
  }
  return data?.engine === 'n8n';
}

/** One ask of a run's workflow, in the shape it names, under the pass its run was handed. */
export async function answerModelAsk(form: FormData, nowMs: number = Date.now()): Promise<GatewayAnswer> {
  const pass = openPass(form.get('pass'), nowMs);
  if (!pass) return refused(401, 'pass');
  const named = form.get('shape');
  const shape = typeof named === 'string' && Object.hasOwn(SHAPES, named) ? SHAPES[named] : undefined;
  if (!shape) return refused(400, 'shape');
  if (!(await withinAllowance(pass.org, `engine-model:${named}:${pass.id}`, shape.perPass))) return refused(429, 'allowance');
  if (!(await withinAllowance(pass.org, `engine-model:${shape.pool.name}`, shape.pool.perOrg))) return refused(429, 'allowance');
  if (!(await connectionStands(pass))) return refused(403, 'connection');
  return shape.answer(form, pass, nowMs);
}

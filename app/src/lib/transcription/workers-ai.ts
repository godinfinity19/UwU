import 'server-only';

import { getCloudflareContext } from '@opennextjs/cloudflare';

import { remoteEar } from '@/lib/edge/remote';
import { servedBy } from '@/lib/served-by';

import { readAnswer, type Heard } from './answer';
import { jsonOf } from './json';
import { refusalOf, refusalThrown, type Refusal } from './refusal';

/**
 * ── The recogniser: Whisper on Workers AI, through the Worker's own binding (ADR-173, plan decision D2) ─────
 *
 * A YouTube video on its owner's file has no captions to read, so the media service sends its sound a chunk at a
 * time, and the model's gateway hears each one here. The model is Whisper large v3 turbo, on the platform's own
 * account (ADR-150), at $0.000513 an audio minute; its input takes the sound as base64, and its answer is read in
 * `answer.ts`, a word at a time. Nothing heard is kept.
 */

export const LISTENER_MODEL = '@cf/openai/whisper-large-v3-turbo';
export const USD_PER_AUDIO_MINUTE = 0.000513;

/**
 * The one method of the Workers AI binding the recogniser calls. Asked for the raw answer, the binding hands back the
 * `Response` itself, a refusal's too, with its status and its headers; without that it throws a refusal's words alone
 * (workerd, `src/cloudflare/internal/ai-api.ts`, and tried on workerd 1.20261023.1).
 */
export type AiRunner = { run(model: string, input: Record<string, unknown>, options: Record<string, unknown>): Promise<unknown> };
const RAW = { returnRawResponse: true } as const;

/** An answer that came and cannot be used: `detail` says what was wrong with it, never what was said in it. */
export type Malformed = { readonly kind: 'malformed'; readonly detail: string };
export type ListenerError = { readonly kind: 'missing' } | Refusal | Malformed;
export type Listened = { readonly ok: true; readonly value: Heard } | { readonly ok: false; readonly error: ListenerError };
export type Listener = (sound: Uint8Array) => Promise<Listened>;

/** The binding named `AI` in the Wrangler files, asked through the edge door on our own server, or undefined elsewhere off the Worker. */
export function aiBinding(): AiRunner | undefined {
  if (servedBy() === 'ovh') return remoteEar;
  try {
    const candidate: unknown = Reflect.get(getCloudflareContext().env, 'AI');
    return typeof candidate === 'object' && candidate !== null && typeof Reflect.get(candidate, 'run') === 'function' ? (candidate as AiRunner) : undefined;
  } catch {
    return undefined;
  }
}

/** The model's own answer to a sound in base64, unread: a `Response`, a refusal's too. */
export const askRaw = (ai: AiRunner, audio: string): Promise<unknown> => ai.run(LISTENER_MODEL, { audio }, RAW);

/** What Whisper answered, unread, or what stands in its place. */
async function askWhisper(ai: AiRunner, sound: Uint8Array): Promise<{ readonly answer: unknown } | { readonly error: ListenerError }> {
  try {
    const raw = await askRaw(ai, Buffer.from(sound).toString('base64'));
    if (!(raw instanceof Response)) return { answer: raw };
    if (!raw.ok) return { error: await refusalOf(raw) };
    const body = await raw.text();
    const answer = jsonOf(body);
    if (answer !== undefined) return { answer };
    return { error: { kind: 'malformed', detail: `not JSON: ${raw.headers.get('content-type') ?? 'no type'}, ${body.length} characters` } };
  } catch (error) {
    return { error: refusalThrown(error) };
  }
}

/** The recogniser on the given binding; with none, every chunk is answered `missing`. */
export function listenWith(ai: AiRunner | undefined): Listener {
  return async (sound) => {
    if (!ai) return { ok: false, error: { kind: 'missing' } };
    const asked = await askWhisper(ai, sound);
    if ('error' in asked) return { ok: false, error: asked.error };
    const read = readAnswer(asked.answer);
    return read.ok ? read : { ok: false, error: { kind: 'malformed', detail: read.detail } };
  };
}

/** The recogniser where the app runs. */
export const listen: Listener = (sound) => listenWith(aiBinding())(sound);

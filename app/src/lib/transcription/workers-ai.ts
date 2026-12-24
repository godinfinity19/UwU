import 'server-only';

import { getCloudflareContext } from '@opennextjs/cloudflare';
import { z } from 'zod';

import { refusalOf, refusalThrown, type Refusal } from './refusal';

/**
 * ── The recogniser: Whisper on Workers AI, through the Worker's own binding (ADR-173, plan decision D2) ─────
 *
 * A YouTube video on its owner's file has no captions to read, so the media service sends its sound a chunk at a
 * time, and the model's gateway hears each one here. The model is Whisper large v3 turbo, on the platform's own
 * account (ADR-150), at $0.000513 an audio minute; its input takes the sound as base64 and its answer gives each
 * segment's words with their start and their end (the model's schema in Cloudflare's documentation repository,
 * `src/content/workers-ai-models/whisper-large-v3-turbo.json`, read 2026-12-20). Nothing heard is kept.
 */

export const LISTENER_MODEL = '@cf/openai/whisper-large-v3-turbo';
export const USD_PER_AUDIO_MINUTE = 0.000513;
/** Far more than ten minutes of anyone's speech hold, at about 150 words a minute. */
const MOST_WORDS = 20_000;
const MOST_SEGMENTS = 5_000;
/** As long as a word the media service takes (`clips/hear.py` LONGEST_WORD). */
const LONGEST_WORD = 200;

/**
 * The one method of the Workers AI binding the recogniser calls. Asked for the raw answer, the binding hands back the
 * `Response` itself, a refusal's too, with its status and its headers; without that it throws a refusal's words alone
 * (workerd, `src/cloudflare/internal/ai-api.ts`, and tried on workerd 1.20261023.1).
 */
export type AiRunner = { run(model: string, input: Record<string, unknown>, options: Record<string, unknown>): Promise<unknown> };
const RAW = { returnRawResponse: true } as const;

/** A word on the chunk's own clock, in the media service's shape (`clips/hear.py`). */
export type HeardWord = { readonly w: string; readonly t0: number; readonly t1: number };
export type Heard = { readonly words: readonly HeardWord[]; readonly seconds: number };
export type ListenerError = { readonly kind: 'missing' } | Refusal | { readonly kind: 'malformed' };
export type Listened = { readonly ok: true; readonly value: Heard } | { readonly ok: false; readonly error: ListenerError };
export type Listener = (sound: Uint8Array) => Promise<Listened>;

const timeShape = z.number().finite().nonnegative();
const answerShape = z.object({
  transcription_info: z.object({ duration: timeShape.optional() }).optional(),
  segments: z
    .array(z.object({ words: z.array(z.object({ word: z.string(), start: timeShape, end: timeShape })).max(MOST_WORDS).optional() }))
    .max(MOST_SEGMENTS),
});

const atMillisecond = (seconds: number): number => Math.round(seconds * 1000) / 1000;

/** The binding named `AI` in the Wrangler files, or undefined off the Worker. */
function aiBinding(): AiRunner | undefined {
  try {
    const candidate: unknown = Reflect.get(getCloudflareContext().env, 'AI');
    return typeof candidate === 'object' && candidate !== null && typeof Reflect.get(candidate, 'run') === 'function' ? (candidate as AiRunner) : undefined;
  } catch {
    return undefined;
  }
}

/** The words Whisper said, each a word of a sane length whose end is not before its start, on a clock of milliseconds. */
function wordsOf(answer: z.infer<typeof answerShape>): HeardWord[] {
  return answer.segments
    .flatMap((segment) => segment.words ?? [])
    .filter((word) => word.end >= word.start && word.word.length <= LONGEST_WORD)
    .slice(0, MOST_WORDS)
    .map((word) => ({ w: word.word, t0: atMillisecond(word.start), t1: atMillisecond(word.end) }));
}

/** What Whisper answered, unread, or the refusal in its place. */
async function askWhisper(ai: AiRunner, sound: Uint8Array): Promise<{ readonly answer: unknown } | { readonly refusal: Refusal }> {
  try {
    const raw = await ai.run(LISTENER_MODEL, { audio: Buffer.from(sound).toString('base64') }, RAW);
    if (!(raw instanceof Response)) return { answer: raw };
    if (!raw.ok) return { refusal: await refusalOf(raw) };
    return { answer: await raw.json().catch(() => null) };
  } catch (error) {
    return { refusal: refusalThrown(error) };
  }
}

/** The recogniser on the given binding; with none, every chunk is answered `missing`. */
export function listenWith(ai: AiRunner | undefined): Listener {
  return async (sound) => {
    if (!ai) return { ok: false, error: { kind: 'missing' } };
    const asked = await askWhisper(ai, sound);
    if ('refusal' in asked) return { ok: false, error: asked.refusal };
    const answer = answerShape.safeParse(asked.answer);
    if (!answer.success) return { ok: false, error: { kind: 'malformed' } };
    const words = wordsOf(answer.data);
    const seconds = answer.data.transcription_info?.duration ?? words.at(-1)?.t1 ?? 0;
    return { ok: true, value: { words, seconds: atMillisecond(seconds) } };
  };
}

/** The recogniser on this Worker's binding. */
export const listen: Listener = (sound) => listenWith(aiBinding())(sound);

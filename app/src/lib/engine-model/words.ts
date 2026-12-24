import 'server-only';

import { reportServerTrouble } from '@/lib/observability/server';
import type { Refusal } from '@/lib/transcription/refusal';
import { listen, USD_PER_AUDIO_MINUTE, type Listened, type Listener, type ListenerError } from '@/lib/transcription/workers-ai';

import { refused, SOUND_MAX_BYTES, type GatewayAnswer } from './answer';
import type { ModelPass } from './pass';

/**
 * ── A chunk's words, the gateway's fourth shape (ADR-173, plan section 5.6) ─────────────────────────────────────
 *
 * A YouTube video on its owner's file is heard a chunk at a time: the media service cuts its sound every ten minutes
 * as MP3 (`clips/hear.py`), and the workflow sends each chunk here with its number. The recogniser hears it on the
 * platform's account (`transcription/workers-ai.ts`), and the answer is the chunk's words on its own clock, which the
 * media service stitches onto the video's. The log keeps how long each chunk was and what it cost, under the run's
 * pass, and never a word of it.
 */

/** A chunk's number: a video of a hundred and sixty hours is a thousand of them. */
const CHUNK_NUMBER = /^[1-9]\d{0,2}$/;

/** An MP3 by its first bytes: an ID3 tag, or a frame's eleven sync bits. */
function isMp3(bytes: Uint8Array): boolean {
  const [a = 0, b = 0, c = 0] = bytes;
  return (a === 0x49 && b === 0x44 && c === 0x33) || (a === 0xff && (b & 0xe0) === 0xe0);
}

async function chunkSoundOf(form: FormData): Promise<Uint8Array | null> {
  const sound = form.get('sound');
  if (!(sound instanceof Blob) || sound.size > SOUND_MAX_BYTES) return null;
  const bytes = new Uint8Array(await sound.arrayBuffer());
  return isMp3(bytes) ? bytes : null;
}

/**
 * How long a chunk is worth asking for. The model is shared by everyone on Cloudflare and refuses when it is full
 * (error 3040, developers.cloudflare.com/workers-ai/platform/errors/, read 2026-12-24). The workflow cannot ask again
 * by itself: n8n tries a node again only when its first item failed, and one chunk unheard fails the whole run (ISSUES
 * BUG-96). So the chunk that was refused, and it alone, is asked for again here after a wait that doubles up to
 * `longestWaitMs`, until `lastStartMs`: the node that asks waits five minutes in all, and on that day a chunk took up
 * to 110 seconds to be heard. Three tries inside eleven seconds, as it was, ended a run while two minutes were left to
 * ask in (ISSUES BUG-100).
 */
export const HEARING_PATIENCE = { firstWaitMs: 2_000, longestWaitMs: 30_000, lastStartMs: 150_000 } as const;

type Clock = { readonly now: () => number; readonly pause: (ms: number) => Promise<void>; readonly random: () => number };
const CLOCK: Clock = { now: Date.now, pause: (ms) => new Promise((done) => setTimeout(done, ms)), random: Math.random };

/** Where the asking for a chunk stands: how many times it was asked for, and for how long. */
type Asking = { readonly tries: number; readonly elapsedMs: number };

/**
 * The wait before a refused chunk is asked for again, or null when it is not worth asking. It is drawn between half and
 * one and a half times its length, so a run's chunks do not come back together; it is never shorter than the time the
 * refusal names, and never past the patience, whose end is one last try.
 */
function waitBefore(refusal: Refusal, { tries, elapsedMs }: Asking, chance: number): number | null {
  const { firstWaitMs, longestWaitMs, lastStartMs } = HEARING_PATIENCE;
  const leftMs = lastStartMs - elapsedMs;
  const namedMs = refusal.retryAfterMs ?? 0;
  if (!refusal.passing || leftMs <= 0 || namedMs > leftMs) return null;
  const grownMs = Math.min(longestWaitMs, firstWaitMs * 2 ** (tries - 1));
  return Math.min(leftMs, Math.max(namedMs, grownMs * (0.5 + chance)));
}

/** What the recogniser said when it did not answer, in one line for the log and the tracker. */
function saidBy(error: ListenerError): string {
  if (error.kind !== 'failed') return error.kind;
  const { detail, status, request } = error;
  return [detail, status && `status ${status}`, request && `request ${request}`].filter(Boolean).join(', ');
}

/** A chunk asked for until it is heard, or until asking is no longer worth it. */
async function hearPatiently(ask: () => Promise<Listened>, who: string, clock: Clock): Promise<{ readonly heard: Listened } & Asking> {
  const startedAt = clock.now();
  for (let tries = 1; ; tries += 1) {
    const heard = await ask();
    const asking: Asking = { tries, elapsedMs: clock.now() - startedAt };
    const waitMs = !heard.ok && heard.error.kind === 'failed' ? waitBefore(heard.error, asking, clock.random()) : null;
    if (heard.ok || waitMs === null) return { heard, ...asking };
    console.warn(`${who}: refused on try ${tries}, asked again in ${Math.round(waitMs)} ms (${saidBy(heard.error)})`);
    await clock.pause(waitMs);
  }
}

/** A chunk nobody heard: told to the log and the tracker with what it was refused with, and answered in one word. */
function unheard(error: ListenerError, { tries, elapsedMs }: Asking, who: string): GatewayAnswer {
  const asked = `${tries} ${tries === 1 ? 'try' : 'tries'} in ${Math.round(elapsedMs / 1000)} s`;
  const { status, code } = error.kind === 'failed' ? error : {};
  reportServerTrouble('engine-model.words', `${who}: the recogniser did not answer, ${asked} (${saidBy(error)})`, 'error', {
    kind: error.kind,
    ...(status ? { status: String(status) } : {}),
    ...(code ? { code: String(code) } : {}),
  });
  return error.kind === 'missing' ? refused(503, 'listener') : refused(502, 'model');
}

/** One chunk of a run's sound, heard under a pass the gateway has opened. */
export async function answerWords(form: FormData, pass: ModelPass, listener: Listener = listen, clock: Clock = CLOCK): Promise<GatewayAnswer> {
  const number = form.get('n');
  if (typeof number !== 'string' || !CHUNK_NUMBER.test(number)) return refused(400, 'chunk');
  const sound = await chunkSoundOf(form);
  if (!sound) return refused(400, 'sound');
  const n = Number(number);
  const who = `[engine-model] chunk ${n} of pass ${pass.id}`;

  const { heard, ...asking } = await hearPatiently(() => listener(sound), who, clock);
  if (!heard.ok) return unheard(heard.error, asking, who);
  const { words, seconds } = heard.value;
  const usd = (seconds / 60) * USD_PER_AUDIO_MINUTE;
  console.warn(`${who}: ${seconds} s heard, ${words.length} words, about $${usd.toFixed(6)}`);
  return { status: 200, body: { n, seconds, words } };
}

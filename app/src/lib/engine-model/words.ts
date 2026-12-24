import 'server-only';

import { reportServerTrouble } from '@/lib/observability/server';
import { listen, USD_PER_AUDIO_MINUTE, type Listened, type Listener } from '@/lib/transcription/workers-ai';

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
 * How long a chunk is worth asking for. The model is shared by everyone on Cloudflare and answers "try again" when it is
 * full (error 3040, developers.cloudflare.com/workers-ai/platform/errors/, read 2026-12-24). The workflow cannot ask
 * again by itself: n8n tries a node again only when its first item failed, and one chunk unheard fails the whole run
 * (ISSUES BUG-96). No try starts after `lastStartMs`: the node that asks waits five minutes in all, and on that day a
 * chunk took up to 110 seconds to be heard.
 */
export const HEARING_PATIENCE = { waitsMs: [1_500, 6_000], lastStartMs: 150_000 } as const;

type Clock = { readonly now: () => number; readonly pause: (ms: number) => Promise<void>; readonly random: () => number };
const CLOCK: Clock = { now: Date.now, pause: (ms) => new Promise((done) => setTimeout(done, ms)), random: Math.random };

/** A chunk asked for again while the recogniser fails, each wait drawn around its length so a run's chunks spread out. */
async function hearPatiently(ask: () => Promise<Listened>, who: string, clock: Clock): Promise<Listened> {
  const startedAt = clock.now();
  let heard = await ask();
  for (const wait of HEARING_PATIENCE.waitsMs) {
    if (heard.ok || heard.error.kind !== 'failed') break;
    const pauseMs = wait * (0.5 + clock.random());
    if (clock.now() + pauseMs - startedAt > HEARING_PATIENCE.lastStartMs) break;
    console.warn(`${who}: asked again in ${Math.round(pauseMs)} ms (${heard.error.detail})`);
    await clock.pause(pauseMs);
    heard = await ask();
  }
  return heard;
}

/** One chunk of a run's sound, heard under a pass the gateway has opened. */
export async function answerWords(form: FormData, pass: ModelPass, listener: Listener = listen, clock: Clock = CLOCK): Promise<GatewayAnswer> {
  const number = form.get('n');
  if (typeof number !== 'string' || !CHUNK_NUMBER.test(number)) return refused(400, 'chunk');
  const sound = await chunkSoundOf(form);
  if (!sound) return refused(400, 'sound');
  const n = Number(number);
  const who = `[engine-model] chunk ${n} of pass ${pass.id}`;

  const heard = await hearPatiently(() => listener(sound), who, clock);
  if (!heard.ok) {
    const line = `${who}: the recogniser did not answer (${heard.error.kind}${'detail' in heard.error ? `: ${heard.error.detail}` : ''})`;
    console.error(line);
    reportServerTrouble('engine-model.words', line, 'error', { kind: heard.error.kind });
    return heard.error.kind === 'missing' ? refused(503, 'listener') : refused(502, 'model');
  }
  const { words, seconds } = heard.value;
  const usd = (seconds / 60) * USD_PER_AUDIO_MINUTE;
  console.warn(`${who}: ${seconds} s heard, ${words.length} words, about $${usd.toFixed(6)}`);
  return { status: 200, body: { n, seconds, words } };
}

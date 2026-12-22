import 'server-only';

import { reportServerTrouble } from '@/lib/observability/server';
import { listen, USD_PER_AUDIO_MINUTE, type Listener } from '@/lib/transcription/workers-ai';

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

/** One chunk of a run's sound, heard under a pass the gateway has opened. */
export async function answerWords(form: FormData, pass: ModelPass, listener: Listener = listen): Promise<GatewayAnswer> {
  const number = form.get('n');
  if (typeof number !== 'string' || !CHUNK_NUMBER.test(number)) return refused(400, 'chunk');
  const sound = await chunkSoundOf(form);
  if (!sound) return refused(400, 'sound');
  const n = Number(number);

  const heard = await listener(sound);
  if (!heard.ok) {
    const line = `[engine-model] chunk ${n} of pass ${pass.id}: the recogniser did not answer (${heard.error.kind}${'detail' in heard.error ? `: ${heard.error.detail}` : ''})`;
    console.error(line);
    reportServerTrouble('engine-model.words', line, 'error', { kind: heard.error.kind });
    return heard.error.kind === 'missing' ? refused(503, 'listener') : refused(502, 'model');
  }
  const { words, seconds } = heard.value;
  const usd = (seconds / 60) * USD_PER_AUDIO_MINUTE;
  console.warn(`[engine-model] chunk ${n} of pass ${pass.id}: ${seconds} s heard, ${words.length} words, about $${usd.toFixed(6)}`);
  return { status: 200, body: { n, seconds, words } };
}

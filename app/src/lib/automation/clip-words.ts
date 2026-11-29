import 'server-only';

import { editorLogLine } from '@/lib/editor/port';
import { editorFor } from '@/lib/editor/router';
import { writeClipWords } from '@/lib/editor/write-words';
import { readCappedBytes } from '@/lib/net/capped-body';
import { askForClip, type ClipFacts, type Door } from '@/lib/templates/content-repost/engine';
import type { PublishingPlatform } from '@/types/db';

import type { Written } from './compose-clip';

/**
 * ── A clips run's words, written with no page open (ADR-143, ADR-139 #4) ──────
 *
 * What "Write the words" does in the publish window, done by the pipeline's minute for every clip of a run: each
 * clip's small copy is heard by the organisation's writer, one clip at a time, for the platforms its clips go to.
 * TikTok is never asked for: its draft for the creator's inbox carries no words of ours. The writer is part of the
 * service, never a condition: an organisation with no writer, a clip with no small copy, a writer that refuses or
 * does not answer in time, each leaves that clip with nothing, so the pipeline lays our plain words and the clip
 * waits for a person. A busy writer is waited on once. Only the clip goes (ADR-138).
 */

/** The largest small copy heard: about five minutes of one, as the page's writer reads it. */
const HEARD_MAX_BYTES = 48 * 1024 * 1024;
/** How long a busy writer is waited on before its clip is left with nothing. */
export const CLIP_WRITER_BUSY_WAIT_MS = 15_000;
/** The most time the writing of one run's words may take; the clips left get nothing. */
export const CLIP_WRITE_BUDGET_MS = 8 * 60_000;

const smallCopyOf = (clip: number): string => `clip-${clip}-preview.mp4`;

export type WrittenClips = { readonly byClip: ReadonlyMap<number, Written | null>; readonly written: number };

type Clock = { readonly now: () => number; readonly wait: (ms: number) => Promise<void> };
const realClock: Clock = { now: Date.now, wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

type Writer = NonNullable<Awaited<ReturnType<typeof editorFor>>>;

/** Each clip's words for the platforms named, in the order the run made them, and how many the writer wrote. */
export async function writeClipsFor(
  orgId: string,
  door: Door,
  engineRunId: string,
  made: readonly ClipFacts[],
  destinations: readonly PublishingPlatform[],
  clock: Clock = realClock,
): Promise<WrittenClips> {
  const numbers = [...made].map((clip) => clip.n).sort((a, b) => a - b);
  const byClip = new Map<number, Written | null>(numbers.map((n) => [n, null]));
  const platforms = [...new Set(destinations)].filter((platform) => platform !== 'tiktok');
  if (platforms.length === 0) return { byClip, written: 0 };
  const model = await writerOf(orgId);
  if (!model) return { byClip, written: 0 };

  const started = clock.now();
  let written = 0;
  for (const n of numbers) {
    const clip = made.find((candidate) => candidate.n === n);
    if (!clip?.preview || clock.now() - started > CLIP_WRITE_BUDGET_MS) continue;
    const heard = await smallCopy(door, engineRunId, n);
    const words = heard === null ? null : await askWriter(model, heard, platforms, clock);
    if (words) written += 1;
    byClip.set(n, words);
  }
  return { byClip, written };
}

async function writerOf(orgId: string): Promise<Writer | null> {
  try {
    return await editorFor(orgId);
  } catch (error) {
    console.error('[automation] reading the writer failed; the clips take our plain words:', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function smallCopy(door: Door, engineRunId: string, n: number): Promise<Uint8Array | null> {
  const file = await askForClip(door, engineRunId, smallCopyOf(n));
  if (!file.ok) return null;
  const bytes = await readCappedBytes({ headers: new Headers(), body: file.value.body }, HEARD_MAX_BYTES);
  return bytes === null || bytes.byteLength === 0 ? null : bytes;
}

/** The writer's words for one clip: asked once, and once more after a wait when it is busy; null when it cannot answer. */
async function askWriter(model: Writer, bytes: Uint8Array, platforms: readonly PublishingPlatform[], clock: Clock): Promise<Written | null> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await writeClipWords(model, { platforms, clip: { bytes } });
    if (result.ok) return { words: result.value.words, held: result.value.held, sensitive: result.value.sensitive };
    if (result.error.kind !== 'limit' || attempt === 2) {
      console.error(`[automation] a clip's words could not be written; it takes our plain words: ${editorLogLine(result.error)}`);
      return null;
    }
    await clock.wait(CLIP_WRITER_BUSY_WAIT_MS);
  }
  return null;
}

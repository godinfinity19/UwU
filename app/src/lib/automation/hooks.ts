import 'server-only';

import { editorLogLine } from '@/lib/editor/port';
import { editorFor } from '@/lib/editor/router';
import { destinationOf, writeStoryHook } from '@/lib/editor/story-hook';
import { readCappedBytes } from '@/lib/net/capped-body';
import { askForClip, type BurnLine, type ClipFacts, type Door } from '@/lib/templates/content-repost/engine';
import { placeOf, type HookSource } from '@/lib/templates/content-repost/hooks';

/**
 * ── A run's hook lines, written with no page open (ADR-141 #3, ADR-139 #4, ADR-152) ──
 *
 * What "Add the hooks" does from the gallery, done by full automation's minute, for a clips run and a stories run
 * alike: each clip's small copy is heard by the writer, one clip at a time, and its line, as the room would burn it,
 * goes to the burn. The writer is part of the service, never a condition: no writer, a clip with no small copy, a
 * writer that refuses or does not answer in time, each gives that clip the plain line (an empty hook, which the
 * media service draws as our own words for where the viewer goes), and a busy writer is waited on once. The lines
 * are handed straight to the burn and kept nowhere (ADR-138).
 */

/** The largest small copy heard: about five minutes of one, as the page's writer reads it. */
const HEARD_MAX_BYTES = 48 * 1024 * 1024;
/** How long a busy writer is waited on before its story takes the plain line. */
export const WRITER_BUSY_WAIT_MS = 15_000;
/** The most time the writing of one run's lines may take; the stories left take the plain line. */
export const WRITE_BUDGET_MS = 8 * 60_000;

const smallCopyOf = (clip: number): string => `clip-${clip}-preview.mp4`;

export type WrittenLines = { readonly lines: readonly BurnLine[]; readonly written: number };

type Clock = { readonly now: () => number; readonly wait: (ms: number) => Promise<void> };
const realClock: Clock = { now: Date.now, wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/**
 * Each clip's line to burn, in the order the run made them, and how many the writer wrote. `source` says what the
 * run made: clips, or stories of one style, which is what tells the writer where each one stands. A clip whose
 * render already drew its line (ADR-166) is given none, so the burn keeps it as it is; it still counts in the others'
 * places.
 */
export async function writeLinesFor(orgId: string, door: Door, engineRunId: string, made: readonly ClipFacts[], source: HookSource, clock: Clock = realClock): Promise<WrittenLines> {
  const numbers = [...made].map((clip) => clip.n).sort((a, b) => a - b);
  const model = await writerOf(orgId);
  const started = clock.now();
  const lines: BurnLine[] = [];
  let written = 0;
  for (const n of numbers) {
    const facts = made.find((clip) => clip.n === n);
    if (facts?.hooked === true) continue;
    const place = placeOf(source, n, numbers);
    const plain = { n, hook: '', destination: destinationOf(place, 'ar'), seconds: facts?.seconds ?? null };
    if (!model || !facts?.preview || clock.now() - started > WRITE_BUDGET_MS) {
      lines.push(plain);
      continue;
    }
    const heard = await smallCopy(door, engineRunId, n);
    const hook = heard === null ? null : await askWriter(model, heard, place, clock);
    if (hook?.hook) written += 1;
    lines.push(hook ? { ...plain, hook: hook.hook ?? '', destination: hook.destination } : plain);
  }
  return { lines, written };
}

async function writerOf(orgId: string): Promise<Awaited<ReturnType<typeof editorFor>>> {
  try {
    return await editorFor(orgId);
  } catch (error) {
    console.error('[automation] reading the writer failed; the clips take the plain line:', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function smallCopy(door: Door, engineRunId: string, n: number): Promise<Uint8Array | null> {
  const file = await askForClip(door, engineRunId, smallCopyOf(n));
  if (!file.ok) return null;
  const bytes = await readCappedBytes({ headers: new Headers(), body: file.value.body }, HEARD_MAX_BYTES);
  return bytes === null || bytes.byteLength === 0 ? null : bytes;
}

type Writer = NonNullable<Awaited<ReturnType<typeof editorFor>>>;

/** The writer's line for one clip: asked once, and once more after a wait when it is busy; null when it cannot answer. */
async function askWriter(model: Writer, bytes: Uint8Array, place: ReturnType<typeof placeOf>, clock: Clock) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const written = await writeStoryHook(model, { clip: { bytes }, place });
    if (written.ok) return written.value;
    if (written.error.kind !== 'limit' || attempt === 2) {
      console.error(`[automation] a clip's hook could not be written; it takes the plain line: ${editorLogLine(written.error)}`);
      return null;
    }
    await clock.wait(WRITER_BUSY_WAIT_MS);
  }
  return null;
}

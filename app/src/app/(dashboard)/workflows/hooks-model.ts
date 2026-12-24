import { isFailure, type ActionResult } from '@/lib/action-result';
import type { HookLanguage } from '@/lib/editor/story-hook';

/**
 * ── Writing a stories run's hook lines, from the page (ADR-141 #3) ───────────
 *
 * The writer is asked for one story at a time (`writeHook`), in the order the run made them, because each answer is a
 * model's hearing of one story and a request holds one. A writer that is busy or out of its minute's allowance is
 * waited on and asked again; once its tries are spent, or for any refusal waiting will not change (a refused key,
 * no credit), the story takes the plain line, so no story waits on the writer (ADR-139 #4). The lines go to the burn
 * as they are. The page carries the loop: closing it stops the writing, and nothing is burned (ISSUES `W-145`).
 * Pure: the page hands in how to ask and how to wait.
 */

/** The waits between a busy writer's tries: three tries in all. */
export const HOOK_WAITS_MS = [15_000, 45_000] as const;

/** The writer's refusals that waiting can change: it was busy, or out of its allowance for the minute. */
const PASSING: ReadonlySet<string> = new Set(['editor.err.unavailable', 'editor.err.limit']);

/** What the writer answered for a story: its words or none, their language, and whether there is a writer at all. */
export type HookAnswer = { readonly hook: string | null; readonly language: HookLanguage; readonly writer: boolean };

/** A story's line as the burn takes it (`burnHooks`): no words is the plain line. */
export type HookLine = { readonly n: number; readonly hook: string | null; readonly language: HookLanguage };

export type WrittenHooks = {
  readonly lines: readonly HookLine[];
  /** false when the organisation has no writer: every story then took the plain line */
  readonly writer: boolean;
};

/** The numbers of the clips whose render drew no line (ADR-166): the only ones the gallery writes and burns. */
export function undrawn(clips: readonly { n: number; hooked?: true }[]): number[] {
  return clips.filter((clip) => clip.hooked !== true).map((clip) => clip.n);
}

/** One story's line: the writer's answer, after its tries, or the plain line. */
async function lineFor(n: number, ask: (n: number) => Promise<ActionResult<HookAnswer>>, wait: (ms: number) => Promise<void>): Promise<{ line: HookLine; writer: boolean }> {
  for (let attempt = 0; ; attempt += 1) {
    const answer = await ask(n);
    if (!isFailure(answer)) return { line: { n, hook: answer.value.hook, language: answer.value.language }, writer: answer.value.writer };
    const delay = HOOK_WAITS_MS[attempt];
    if (!PASSING.has(answer.key) || delay === undefined) return { line: { n, hook: null, language: 'ar' }, writer: true };
    await wait(delay);
  }
}

/** Every story's line, asked in order; `onStory` hears which story is being written, by its place in `stories`. */
export async function writeHooks(
  stories: readonly number[],
  ask: (n: number) => Promise<ActionResult<HookAnswer>>,
  wait: (ms: number) => Promise<void>,
  onStory?: (index: number) => void,
): Promise<WrittenHooks> {
  const lines: HookLine[] = [];
  let writer = true;
  for (const [index, n] of stories.entries()) {
    onStory?.(index);
    const written = await lineFor(n, ask, wait);
    lines.push(written.line);
    writer &&= written.writer;
  }
  return { lines, writer };
}

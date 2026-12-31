import { isFailure, type ActionResult } from '@/lib/action-result';
import type { ChosenVideo, FileFacts } from '@/lib/templates/content-repost/find';

import { readDurationMs } from './file-length';
import { unansweredWords, waitingForFile, type FieldState } from './source-field-model';

/**
 * ── A video named before its file ───────────────────────────────────────────
 *
 * Its person says which video on the channel's list, and the file they bring is held to that one alone, never looked
 * for over the channel. Client-safe.
 */

export type CheckFile = (video: ChosenVideo, facts: FileFacts) => Promise<ActionResult<{ title: string }>>;

export type HoldControl = {
  readonly signal: AbortSignal;
  /** told once when nothing answered: worth telling whoever watches the product (`reportTrouble`) */
  readonly troubled?: (error: unknown) => void;
};

/**
 * `file` held to the chosen video.
 *
 * @returns something to start on when it is that video's, the video still chosen when not, or null when another ask took
 *   this one's place and nothing is to change
 */
export async function holdTo(chosen: ChosenVideo, file: File, check: CheckFile, { signal, troubled }: HoldControl): Promise<FieldState | null> {
  const facts: FileFacts = { name: file.name, sizeBytes: file.size, durationMs: await readDurationMs(file) };
  let answer: ActionResult<{ title: string }>;
  try {
    answer = await check(chosen, facts);
  } catch (error) {
    if (signal.aborted) return null;
    troubled?.(error);
    return waitingForFile(chosen, unansweredWords(error));
  }
  if (signal.aborted) return null;
  if (isFailure(answer)) return waitingForFile(chosen, answer);
  const { seconds: _seconds, ...video } = chosen;
  return { kind: 'found', file, facts, video: { ...video, title: answer.value.title }, chosen };
}

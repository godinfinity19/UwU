import { fail, isFailure, type ActionResult } from '@/lib/action-result';
import { LINK_WORDS, type ChosenVideo, type FileFacts, type LinkAnswer } from '@/lib/templates/content-repost/find';
import { youtubeVideoId } from '@/lib/templates/content-repost/link';

import { readDurationMs } from './file-length';
import { unansweredWords, waitingForFile, type FieldState } from './source-field-model';

/**
 * ── A video named before its file ───────────────────────────────────────────
 *
 * By a pasted link, or on the channel's list: the person says which video, and the file they bring is held to that one
 * alone, never looked for over the channel. A link is only a name: nothing is read from it (YouTube's developer
 * policies, III.E.1.a), and text that names no video is refused here, with nothing asked. Each ask answers what the
 * field holds now, or null when another took its place and nothing is to change. Client-safe.
 */

export type ReadLink = (link: string) => Promise<ActionResult<LinkAnswer>>;
export type CheckFile = (video: ChosenVideo, facts: FileFacts) => Promise<ActionResult<{ title: string }>>;

export type NamingControl = {
  readonly signal: AbortSignal;
  /** told once when nothing answered: worth telling whoever watches the product (`reportTrouble`) */
  readonly troubled?: (error: unknown) => void;
};

/** The video `link` names, chosen and waiting for its file, or why it is not taken. */
export async function nameByLink(link: string, ask: ReadLink, control: NamingControl): Promise<FieldState | null> {
  const refused = (failure: ReturnType<typeof fail>): FieldState => ({ kind: 'refused', failure, link });
  if (youtubeVideoId(link) === null) return refused(fail('lts.link.notALink'));
  const answer = await answerOf(() => ask(link), control);
  if (answer === null) return null;
  if (isFailure(answer)) return refused(answer);
  return answer.value.state === 'yours' ? waitingForFile(answer.value.video) : refused(fail(LINK_WORDS[answer.value.why]));
}

/** `file` held to the chosen video: something to start on when it is that video's, and the video still chosen when not. */
export async function holdTo(chosen: ChosenVideo, file: File, check: CheckFile, control: NamingControl): Promise<FieldState | null> {
  const facts: FileFacts = { name: file.name, sizeBytes: file.size, durationMs: await readDurationMs(file) };
  const answer = await answerOf(() => check(chosen, facts), control);
  if (answer === null) return null;
  if (isFailure(answer)) return waitingForFile(chosen, answer);
  const { seconds: _seconds, ...video } = chosen;
  return { kind: 'found', file, facts, video: { ...video, title: answer.value.title }, chosen };
}

/** One ask's answer, words where nothing answered, or null once another ask took its place. */
async function answerOf<T>(ask: () => Promise<ActionResult<T>>, { signal, troubled }: NamingControl): Promise<ActionResult<T> | null> {
  try {
    const answer = await ask();
    return signal.aborted ? null : answer;
  } catch (error) {
    if (signal.aborted) return null;
    troubled?.(error);
    return unansweredWords(error);
  }
}

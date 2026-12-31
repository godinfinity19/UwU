import { fail, isFailure, type ActionResult } from '@/lib/action-result';
import { LINK_WORDS, type FileFacts, type LinkAnswer, type NamedVideo } from '@/lib/templates/content-repost/find';
import { youtubeVideoId } from '@/lib/templates/content-repost/link';

import { readDurationMs } from './file-length';
import { unansweredWords, whenNamed, type FieldState } from './source-field-model';

/**
 * ── A video named before its file ───────────────────────────────────────────
 *
 * By a pasted link, or on the channel's list: the person says which video, and a file they bring is held to that one
 * alone, never looked for over the channel; where Google hands the file over they need bring none. A link is only a
 * name: nothing is read from it (YouTube's developer policies, III.E.1.a), and text that names no video is refused
 * here, with nothing asked. Each ask answers what the field holds now, or null when another took its place and nothing
 * is to change. Client-safe.
 */

export type ReadLink = (link: string) => Promise<ActionResult<LinkAnswer>>;
export type CheckFile = (video: NamedVideo, facts: FileFacts) => Promise<ActionResult<{ title: string }>>;

export type NamingControl = {
  readonly signal: AbortSignal;
  /** told once when nothing answered: worth telling whoever watches the product (`reportTrouble`) */
  readonly troubled?: (error: unknown) => void;
};

/** The video `link` names, or why it is not taken. */
export async function nameByLink(link: string, ask: ReadLink, control: NamingControl): Promise<FieldState | null> {
  const refused = (failure: ReturnType<typeof fail>): FieldState => ({ kind: 'refused', failure, link });
  if (youtubeVideoId(link) === null) return refused(fail('lts.link.notALink'));
  const answer = await answerOf(() => ask(link), control);
  if (answer === null) return null;
  if (isFailure(answer)) return refused(answer);
  return answer.value.state === 'yours' ? whenNamed(answer.value.video) : refused(fail(LINK_WORDS[answer.value.why]));
}

/** `file` held to the named video: something to start on when it is that video's, and the video still named when not. */
export async function holdTo(chosen: NamedVideo, file: File, check: CheckFile, control: NamingControl): Promise<FieldState | null> {
  const facts: FileFacts = { name: file.name, sizeBytes: file.size, durationMs: await readDurationMs(file) };
  const answer = await answerOf(() => check(chosen, facts), control);
  if (answer === null) return null;
  if (isFailure(answer)) return whenNamed(chosen, answer);
  const { videoId, accountId, picture } = chosen;
  return { kind: 'found', file, facts, video: { videoId, accountId, title: answer.value.title, picture }, chosen };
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

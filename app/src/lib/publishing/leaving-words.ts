import type { ActionResult } from '@/lib/action-result';
import type { Translator } from '@/lib/i18n';

/**
 * ── What a removal's window says goes with it (W-170) ────────────────────────
 *
 * The counts `leaving.ts` reads, said in a sentence or two: what waits here for its time is cancelled, and what a
 * platform holds for later still goes out and is deleted on that platform. When nothing could be counted, the window
 * still says that anything waiting is cancelled. Client-safe and zod-free.
 */

/** What a removal takes with it: publications waiting here, cancelled; and those a platform holds, which it still publishes. */
export type Leaving = {
  readonly cancelled: number;
  readonly atPlatform: number;
  /** Google hands the channel's videos over too, and may end that permission with the connection */
  readonly endsExport?: boolean;
};

/**
 * The counts as a removal's question reads them: the action's answer, or nothing counted when it refused, failed or
 * could not be reached. The counts only add words to a question that stands without them, so a call that threw (a
 * deploy between the page and the call, a network that dropped) is never let take the question down with it.
 */
export async function leavingFrom(read: () => Promise<ActionResult<Leaving>>): Promise<Leaving | null> {
  try {
    const answer = await read();
    return answer.ok ? answer.value : null;
  } catch {
    return null;
  }
}

/** The words a removal's window adds about what goes with it; empty when nothing waits. */
export function leavingWords(t: Translator, leaving: Leaving | null): string {
  if (leaving === null) return t('leaving.unread');
  const said: string[] = [];
  if (leaving.cancelled > 0) said.push(t('leaving.cancelled', { n: leaving.cancelled }));
  if (leaving.atPlatform > 0) said.push(t('leaving.atFacebook', { n: leaving.atPlatform }));
  if (leaving.endsExport) said.push(t('pub.account.removeExport'));
  return said.join(' ');
}

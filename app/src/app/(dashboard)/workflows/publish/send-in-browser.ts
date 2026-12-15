import type { Failure } from '@/lib/action-result';
import { reportTrouble } from '@/lib/observability/client';
import { isFromEarlierBuild } from '@/lib/stale-build';

import { sendUntilAnswered, unansweredAnswer, type FailedTry } from './send-model';

/**
 * One request of a publish window, sent from the browser until something answers it (`sendUntilAnswered`, ISSUES
 * `BUG-59`): sent again after a pause when it got no answer at all, never when the page is from an earlier build
 * (only a reload cures that), and told to the error tracker whenever a try went unanswered. When none was answered,
 * what its accounts say comes from `unansweredAnswer`: to reload when the page is from an earlier build, otherwise
 * (null) to look before sending again.
 */
export async function sendInBrowser<T>(send: () => Promise<T>, accounts: number, form?: FormData): Promise<T | Failure | null> {
  const sent = await sendUntilAnswered(send, {
    pause: (ms) => new Promise<void>((resolve) => window.setTimeout(resolve, ms)),
    now: () => performance.now(),
    mayRetry: (error) => !isFromEarlierBuild(error),
  });
  tellUnanswered(sent, accounts, form);
  return sent.answer ?? unansweredAnswer(sent.failed);
}

/**
 * A send that went unanswered at least once, told to the error tracker (ADR-169): as an error when no try was
 * answered, as a warning when a later one was. What goes with it are counts that tell a network from a request too
 * heavy for it (how long each try took to fail, how many covers and bytes it carried, whether the browser believed it
 * was online), never a word of the post, an account or a name.
 */
function tellUnanswered(sent: { readonly answer: unknown; readonly failed: readonly FailedTry[] }, accounts: number, form: FormData | undefined): void {
  const first = sent.failed[0];
  const last = sent.failed.at(-1);
  if (!first || !last) return;
  const answered = sent.answer !== null;
  const pictures = form ? [...form.values()].filter((value): value is File => value instanceof Blob) : [];
  reportTrouble(answered ? 'publish.retried' : 'publish.send', last.error, {
    tries: sent.failed.length + (answered ? 1 : 0),
    accounts,
    covers: pictures.length,
    coverBytes: pictures.reduce((sum, picture) => sum + picture.size, 0),
    firstFailedAfterMs: Math.round(first.afterMs),
    lastFailedAfterMs: Math.round(last.afterMs),
    online: navigator.onLine,
  });
}

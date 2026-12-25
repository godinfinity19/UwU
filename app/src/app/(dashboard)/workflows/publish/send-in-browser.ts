import type { Failure } from '@/lib/action-result';
import { reportTrouble } from '@/lib/observability/client';
import { isFromEarlierBuild } from '@/lib/stale-build';

import type { DraftAccount } from '@/lib/publishing/draft';
import { sendUntilAnswered, sentOf, unansweredAnswer, type FailedTry, type PublishAnswer } from './send-model';
import type { Sending } from './send-progress';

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

/** One request a window sends: whom it goes to, and how it is posted. */
export type SendJob = {
  readonly accounts: readonly DraftAccount[];
  readonly post: () => Promise<PublishAnswer>;
  /** the covers the request carries, counted if it gets no answer */
  readonly form?: FormData;
};

/**
 * A window's requests, one after another. The page carries the sending: the browser asks before it is left, since the
 * accounts not yet answered would go unsent. Each answer is written to its own request's rows, the next ones in the
 * list's order (a story's accounts after the stories before it), and `onSent` reads the run again, so the clip's card
 * and the window say the same.
 */
export async function carrySends(jobs: readonly SendJob[], show: (change: (state: Sending) => Sending) => void, onSent: () => unknown): Promise<void> {
  const askBeforeLeaving = (event: BeforeUnloadEvent): void => event.preventDefault();
  window.addEventListener('beforeunload', askBeforeLeaving);
  try {
    let answered = 0;
    for (const { accounts, post, form } of jobs) {
      show((state) => ({ ...state, flight: accounts.length }));
      // a request that got no answer at all is sent again, twice: the server takes a clip once per account. Still
      // none: each of its lines says to look before sending again, or to reload after a deploy in between (BUG-59)
      const answer = await sendInBrowser(post, accounts.length, form);
      const first = answered;
      answered += accounts.length;
      const at = answered;
      show((state) => ({ ...state, at, rows: state.rows.map((row, i) => (i >= first && i < at ? { ...row, sent: sentOf(answer, row.account.id) } : row)) }));
      void onSent();
    }
  } finally {
    window.removeEventListener('beforeunload', askBeforeLeaving);
  }
}

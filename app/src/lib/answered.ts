import { unstable_rethrow } from 'next/navigation';

import { fail, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { reportTrouble } from '@/lib/observability/client';
import { isFromEarlierBuild } from '@/lib/stale-build';

/**
 * A server action that writes, and always answers. A request that never came back (the network, a deploy in between)
 * would else leave its button busy or its place empty for good, or take the whole page to the error
 * boundary: the answer says to look, since a write may well have been made, and the tracker is told.
 */
export function answered<A extends unknown[], R>(name: string, send: (...args: A) => Promise<R>): (...args: A) => Promise<R | Failure> {
  return always(name, send, 'err.unanswered');
}

/** The same for an action that only reads: nothing was done, so there is nothing to check, only something to read again. */
export function answeredRead<A extends unknown[], R>(name: string, read: (...args: A) => Promise<R>): (...args: A) => Promise<R | Failure> {
  return always(name, read, 'err.notRead');
}

function always<A extends unknown[], R>(name: string, send: (...args: A) => Promise<R>, lost: MessageKey): (...args: A) => Promise<R | Failure> {
  return async (...args) => {
    try {
      return await send(...args);
    } catch (error) {
      // a redirect the action asked for is Next's to follow
      unstable_rethrow(error);
      if (isFromEarlierBuild(error)) return fail('err.stale.body');
      reportTrouble('action.unanswered', error, { action: name, online: navigator.onLine });
      return fail(lost);
    }
  };
}

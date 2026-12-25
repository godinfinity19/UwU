import { unstable_rethrow } from 'next/navigation';

import { fail, type ActionResult } from '@/lib/action-result';
import { reportTrouble } from '@/lib/observability/client';
import { isFromEarlierBuild } from '@/lib/stale-build';

/**
 * A server action that always answers. A request that never came back (the network, a deploy in between) would else
 * leave its button busy or its place empty for good, or reach the error boundary, whose words say nothing was changed
 * while a write may well have been made: the answer says to look, and the tracker is told.
 */
export function answered<A extends unknown[], T>(
  name: string,
  send: (...args: A) => Promise<ActionResult<T>>,
): (...args: A) => Promise<ActionResult<T>> {
  return async (...args) => {
    try {
      return await send(...args);
    } catch (error) {
      // a redirect the action asked for is Next's to follow
      unstable_rethrow(error);
      if (isFromEarlierBuild(error)) return fail('err.stale.body');
      reportTrouble('action.unanswered', error, { action: name, online: navigator.onLine });
      return fail('err.unanswered');
    }
  };
}

'use client';

import { useCallback, useState } from 'react';

/**
 * Work a press waits on (a server action, a read), and whether any of it is still going.
 *
 * It stands where the async form of `useTransition` would, and ties nothing else to the wait: React shows no other
 * transition until every async one has ended, and a change of page is a transition. Behind a press on an engine that
 * said nothing, another page came ten seconds late (ISSUES `W-273`). A failure the work does not catch is thrown as
 * the component draws, as React throws an action's: the page's error boundary hears it, and a server action's redirect
 * reaches the router. A form's own `action` is a transition whatever it calls: a form that waits on anything but our own
 * database takes this hook in its `onSubmit` instead (`engines/use-engine-form.ts`).
 */
export function useWork(): readonly [going: boolean, start: <T>(work: () => Promise<T>) => Promise<T | undefined>] {
  const [going, setGoing] = useState(0);
  const [failure, setFailure] = useState<{ readonly error: unknown } | null>(null);
  if (failure) throw failure.error;

  const start = useCallback(<T,>(work: () => Promise<T>) => {
    setGoing((n) => n + 1);
    return work()
      .catch((error: unknown) => {
        setFailure({ error });
        return undefined;
      })
      .finally(() => setGoing((n) => n - 1));
  }, []);
  return [going > 0, start];
}

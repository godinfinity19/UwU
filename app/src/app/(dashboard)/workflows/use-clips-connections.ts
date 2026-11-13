'use client';

import { useEffect, useMemo, useState } from 'react';

import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';

import { askableConnections, askTwice, readyConnections } from './clips-model';
import { useClipsSource } from './clips-source';

/** How long after a question that could not be asked it is asked once more. */
const ASK_AGAIN_MS = 6_000;

/**
 * The connections clips can be made on. Each n8n connection the last test did not find broken has its engine
 * asked, while the page is open, whether it holds the clips workflow the media add-on installs
 * (`checkClipsReady`); a question that could not be asked is asked once more, and all are asked again only
 * when the organization's connections change. A connection clips were set up on keeps its card until its
 * engine says no; one never set up is offered only on a yes: the template is `soon` (ADR-058), and the card
 * shows only where it works. Nothing is kept: the engine's word decides each time the page is opened.
 */
export function useClipsConnections(): EngineConnection[] {
  const { view } = useWorkspace();
  const { ready } = useClipsSource();
  const { connections, installs } = view.data;
  // the ids asked about, as one value: a workspace read again hands a new list of the same connections
  const asked = askableConnections(connections)
    .map((c) => c.id)
    .join(' ');
  const [said, setSaid] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  useEffect(() => {
    let wanted = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // a pause the page's leaving cuts short: its timer is cleared, so the second question is never sent
    const pause = () =>
      new Promise<boolean>((resolve) => {
        timers.push(setTimeout(() => resolve(wanted), ASK_AGAIN_MS));
      });
    for (const id of asked.split(' ').filter((part) => part !== '')) {
      void askTwice(() => ready(id), pause).then((answer) => {
        if (wanted && answer !== null) setSaid((known) => (known.get(id) === answer ? known : new Map(known).set(id, answer)));
      });
    }
    return () => {
      wanted = false;
      timers.forEach(clearTimeout);
    };
  }, [asked, ready]);

  return useMemo(() => readyConnections(connections, said, installs), [connections, said, installs]);
}

'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import type { Failure } from '@/lib/action-result';
import { can } from '@/lib/org/types';
import { useRole } from '@/lib/org/role-context';
import { useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { useWork } from '@/lib/use-work';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

import { setUpClips } from './clips-actions';

/**
 * ── Setting clips up on a connection, wherever the card offers it ──────────
 *
 * Where clips were never set up, and wherever the engine said they no longer
 * are (`clips.err.notSetUp`: it stopped taking this connection's run key while
 * the install stayed active): the one control that sets them up, for a role
 * that may hand the engine a key (`engines.manage`); the others read who can.
 * The connection it acts on is the tile's it sits in (`ClipsTarget`).
 */

type Target = { readonly connectionId: string; readonly label: string };

const TargetCtx = createContext<Target | null>(null);

/** The connection the set-up controls under it act on. */
export function ClipsTarget({ connectionId, label, children }: Target & { children: ReactNode }) {
  const target = useMemo(() => ({ connectionId, label }), [connectionId, label]);
  return <TargetCtx.Provider value={target}>{children}</TargetCtx.Provider>;
}

function useTarget(): Target {
  const target = useContext(TargetCtx);
  if (!target) throw new Error('A clips set-up control must sit inside <ClipsTarget>');
  return target;
}

/**
 * The control that sets clips up on the tile's connection: "Set up on …" the first time, "Set up again" where
 * the engine stopped taking the run key. `onSetUp` runs once the server says it is done, before the page is
 * read again; the caller moves the focus on, since this control goes away with what it answered.
 */
export function SetUpControl({ again = false, onSetUp }: { again?: boolean; onSetUp: () => void }) {
  const t = useT();
  const { connectionId, label } = useTarget();
  const mayManage = can(useRole(), 'engines.manage');
  const { toast, retry } = useWorkspace();
  const [pending, start] = useWork();
  const [refusal, setRefusal] = useState<Failure | null>(null);

  if (!mayManage) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
        {t(again ? 'clips.setUp.adminAgain' : 'clips.setUp.admin')}
      </p>
    );
  }

  const setUp = () => {
    if (pending) return;
    start(async () => {
      const res = await setUpClips(connectionId);
      if (!res.ok) {
        setRefusal(res);
        return;
      }
      setRefusal(null);
      onSetUp();
      toast('ok', t(again ? 'clips.setUp.redone' : 'clips.setUp.done', { label: isolate(label) }));
      retry();
    });
  };

  const words = pending ? t('clips.setUp.working') : again ? t('clips.setUp.again') : t('clips.setUp.action', { label: isolate(label) });
  return (
    <div className="flex flex-col items-start gap-2">
      {/* `aria-disabled` while it works: a button that disables itself under the finger drops focus to the page */}
      <Button size="sm" icon="key" className="max-w-full" aria-disabled={pending || undefined} onClick={setUp}>
        <span className="min-w-0 truncate">{words}</span>
        {/* which connection, for a screen reader: the words alone are the same on every tile */}
        {again ? (
          <span className="sr-only">
            {' — '}
            <bdi>{label}</bdi>
          </span>
        ) : null}
      </Button>
      {refusal ? <Refusal failure={refusal} /> : null}
    </div>
  );
}

/** Not set up, or set up and since changed: what the server would say, and the one control that sets it up. */
export function ClipsSetUp({ again, onSetUp }: { again: boolean; onSetUp: () => void }) {
  const t = useT();
  const { installsUnread } = useWorkspace();
  // it may well be set up already: nothing to offer until that is read
  if (installsUnread) return <p className="text-body text-ink-600">{t('state.incomplete.title')}</p>;
  return (
    <div className="flex flex-col items-start gap-2">
      {/* an install that is no longer active says what the server says when it is asked to make clips through one */}
      <p className="text-body text-ink-600">{again ? t('clips.err.notSetUp') : t('clips.setUp.needed')}</p>
      <SetUpControl again={again} onSetUp={onSetUp} />
    </div>
  );
}

/** What the server answered when it refused, in place, until the next try. */
export function Refusal({ failure }: { failure: Failure }) {
  const t = useT();
  return (
    <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
      {t(failure.key, failure.params)}
    </p>
  );
}

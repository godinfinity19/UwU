'use client';

import { useCallback, useEffect, useState } from 'react';

import { can } from '@/lib/org/types';
import { useRole } from '@/lib/org/role-context';
import type { WorkflowRun } from '@/lib/workspace/types';

import { mayNeedFile } from '@/lib/runs/status';
import { neededFrom } from '@/lib/uploads/upload-model';
import { useAskedFiles, useUploads, type AskedFile } from './upload-provider';
import { wayTo } from '@/lib/uploads/way';

export type FileNeeded = {
  readonly state: 'no' | 'asking' | 'yes' | 'unreachable';
  /** ask again after an answer that said nothing */
  readonly retry: () => void;
};

type Answered = { readonly runId: string; readonly state: 'no' | 'yes' | 'unreachable' };

const FROM_ASKED: Readonly<Record<AskedFile, FileNeeded['state']>> = { whole: 'no', missing: 'yes', unreachable: 'unreachable' };

/**
 * Whether a run needs its video's file from this person. Most runs are told apart from their own data (`mayNeedFile`);
 * one that may is asked about once, since an upload that broke leaves the run waiting with nothing in its data to say so.
 * A run this tab is sending or sent needs nothing more, and someone who may not send is never offered it. A failed
 * question is never a yes.
 */
export function useFileNeeded(run: WorkflowRun | null): FileNeeded {
  const { holds, uploadOf } = useUploads();
  const asked = useAskedFiles();
  const role = useRole();
  const upload = run ? uploadOf(run.id) : undefined;
  const isMine = run !== null && (holds(run.id) || upload?.state === 'sending' || upload?.state === 'done');
  const runId = run && !isMine && mayNeedFile(run) && can(role, 'workflows.manage') ? run.id : null;
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (runId === null || asked !== undefined) return undefined;
    let isWanted = true;
    void wayTo(runId)
      .ask()
      .then(neededFrom, () => 'unreachable' as const)
      .then((state) => {
        if (isWanted) setAnswered({ runId, state });
      });
    return () => {
      isWanted = false;
    };
  }, [runId, asked, attempt]);

  const retry = useCallback(() => {
    setAnswered(null);
    setAttempt((n) => n + 1);
  }, []);

  if (runId === null) return { state: 'no', retry };
  if (asked !== undefined) {
    const said = asked[runId];
    return { state: said ? FROM_ASKED[said] : 'asking', retry };
  }
  return { state: answered?.runId === runId ? answered.state : 'asking', retry };
}

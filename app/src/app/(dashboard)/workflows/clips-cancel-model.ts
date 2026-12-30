import type { ActionResult, Failure } from '@/lib/action-result';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import type { RunStatus } from '@/lib/workspace/types';

import type { CancelAnswer } from './clips-cancel-actions';

/**
 * What the control that cancels a run shows (PRD-71): the offer while the run waits or works, that it is stopping from
 * the press until its server says it ended, and nothing for a run that is over, since its clips are out or it stopped
 * by itself. `over` is the end of a cancel asked for on this page: nothing to press, one place for the focus to go.
 */
export type CancelFace = 'offer' | 'stopping' | 'over' | 'none';

export function cancelFace(run: {
  readonly status: RunStatus;
  /** its server says a person asked for it to stop */
  readonly stopping: boolean;
  /** it was asked for here, and the server took it */
  readonly asked: boolean;
  /** whoever may start a run may cancel one (`workflows.manage`) */
  readonly mayManage: boolean;
}): CancelFace {
  if (!run.mayManage) return 'none';
  if (run.status !== 'queued' && run.status !== 'running') return run.asked ? 'over' : 'none';
  return isBeingStopped(run) ? 'stopping' : 'offer';
}

/** Whether a run is being stopped: its server says so, or took the press made here, which is known before its next read. */
export function isBeingStopped(run: { readonly status: RunStatus; readonly stopping: boolean; readonly asked: boolean }): boolean {
  return (run.status === 'queued' || run.status === 'running') && (run.stopping || run.asked);
}

/** What the page holds after the server answered. A run that had ended before the press was not cancelled by it. */
export function afterAsking(answer: ActionResult<CancelAnswer>): { readonly asked: boolean; readonly failure: Failure | null } {
  return answer.ok ? { asked: answer.value.word !== 'ended', failure: null } : { asked: false, failure: answer };
}

/** Whether the run's server was sent a copy of the person's own file, which goes with the run. The ready sample stays. */
export function sentItsFile(request: RunRequest | null | undefined): boolean {
  return Boolean(request?.file) && request?.ready !== true;
}

import type { MessageKey } from '@/lib/i18n';
import type { WorkflowRun } from '@/lib/workspace/types';

/**
 * ── How a run stands, as every page says it ──
 *
 * The word for a run's status and whether it still waits for its video's file. The shell (top bar, palette, activity),
 * the overview, the runs page and the Workflows pages read the same rules. Pure and client-safe.
 */

/** A run as a page sees it: what the workspace holds of it, and whether it is being stopped, which its row never says. */
export type SeenRun = WorkflowRun & {
  /** a person asked for it to stop (PRD-71), and its server has yet to say it has */
  readonly isStopping?: boolean;
};

/* ── a run that waits for its video's file ──────────────────────────────── */

/**
 * Whether a run may still need its video's file, from what the page holds of it: one that waits or works, was asked
 * for on a file or on an owner's video (`owner` beside `file`: the older window kept no file), and whose server holds
 * it neither already (`ready`) nor since (`fileWhole`). One that works, only while its first stage, receiving the file,
 * has not begun. A waiting run is not told apart by its stages alone. One that is being stopped needs nothing more.
 */
export function mayNeedFile(run: SeenRun): boolean {
  if (run.isStopping || (run.status !== 'queued' && run.status !== 'running')) return false;
  const request = run.request;
  if (!request || !(request.file || request.owner) || request.ready === true || request.fromGoogle === true || request.fileWhole === true) return false;
  return run.status === 'queued' || isBeforeItsFile(run);
}

/** Whether a run at work has yet to be let at its file. */
function isBeforeItsFile(run: WorkflowRun): boolean {
  const first = run.progress?.stages[0];
  return first?.id === 'receive' && first.state === 'pending';
}

/**
 * The word for how a run stands, wherever its status is printed. While a run waits or works, this tab's upload says
 * more than the run does: a file on its way is uploading, and once it is in the run is never said to wait for it. One
 * that is being stopped says that alone.
 */
export function statusKey(run: SeenRun, upload?: 'sending' | 'stopped' | 'done'): MessageKey {
  if (run.status !== 'queued' && run.status !== 'running') return `runs.status.${run.status}`;
  if (run.isStopping) return 'runs.status.stopping';
  if (upload === 'sending') return 'runs.status.uploading';
  if (upload === 'done') return `runs.status.${run.status}`;
  if (run.status !== 'running') return `runs.status.${run.status}`;
  if (run.request?.fromGoogle && isBeforeItsFile(run)) return 'runs.status.fromGoogle';
  return mayNeedFile(run) ? 'runs.status.waitingFile' : 'runs.status.running';
}

/** Whether a run works on nothing yet because its file is not in, as its status says. */
export function waitsForFile(run: Parameters<typeof statusKey>[0], upload?: Parameters<typeof statusKey>[1]): boolean {
  const key = statusKey(run, upload);
  return key === 'runs.status.uploading' || key === 'runs.status.waitingFile';
}

/**
 * Whether nothing can be made of a run yet because its file is not in: it is on its way from this tab, or the run may
 * still need it. Wider than `waitsForFile`, which is about the run's own line, where one that waits its turn says that:
 * a count of what is at work takes neither.
 */
export function lacksItsFile(run: SeenRun, upload?: 'sending' | 'stopped' | 'done'): boolean {
  return !run.isStopping && upload !== 'done' && (upload === 'sending' || mayNeedFile(run));
}

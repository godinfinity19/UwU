import { TEMPLATE_ORDER, isTemplateId, type TemplateId } from '@/lib/templates/catalog';
import { workflowPageOf } from '@/lib/templates/pages';
import type { WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';

import { lacksItsFile } from '@/lib/runs/status';

/**
 * ── The Workflows list, as rows (ADR-114, the owner's Miro board, frame 01) ──
 *
 * One row a workflow: the catalogue's, each open where it works for this
 * organization and locked where it is not built (ADR-058), then any install of
 * a workflow the catalogue does not know. A row says how the workflow stands
 * (running, enabled, waiting to be set up, soon), how many of its runs wait or
 * work, when it last did something, and the way into its page when it has one.
 *
 * Pure and free of zod, so the page can import it; the page supplies which
 * workflows work today (an engine's own word, asked while it is open) and the
 * names as they are read.
 */

/** How a workflow stands for the organization: working now, set up, open but not set up, or not built. */
export type WorkflowRowState = 'running' | 'enabled' | 'setup' | 'soon';

type Standing = {
  readonly state: WorkflowRowState;
  /** the workflow's own page; null for a locked row and for a workflow that has none */
  readonly href: string | null;
  /** its runs that wait or work, their files in */
  readonly working: number;
  /** when one of its runs last ended or started */
  readonly lastAt: string | null;
};

/** A catalogue workflow, with the install it runs through when it has one. */
export type TemplateRow = Standing & { readonly kind: 'template'; readonly id: TemplateId; readonly install: WorkflowInstall | null };
/** An install of a workflow the catalogue does not list: made for this organization alone. */
export type InstallRow = Standing & { readonly kind: 'install'; readonly install: WorkflowInstall };
export type WorkflowRow = TemplateRow | InstallRow;

export type WorkflowListInput = {
  readonly installs: readonly WorkflowInstall[];
  readonly runs: readonly WorkflowRun[];
  /** the catalogue workflows that work for this organization today, whatever the catalogue says of them at large */
  readonly available: ReadonlySet<TemplateId>;
  /** where this tab's upload of a run's file stands; nothing is being sent where it is left out */
  readonly uploadOf?: UploadOf;
};

/** How the upload of a run's file stands in this tab, by the run's id. */
type UploadOf = (runId: string) => Parameters<typeof lacksItsFile>[1];

/** Whether a run waits or works with all it needs: one whose file is not in yet is neither (ADR-211). */
const isWorking = (run: WorkflowRun, uploadOf?: UploadOf): boolean =>
  (run.status === 'queued' || run.status === 'running') && !lacksItsFile(run, uploadOf?.(run.id));

/** How many runs wait or work, whatever workflow they are of: the list's second figure. */
export function workingCount(runs: readonly WorkflowRun[], uploadOf?: UploadOf): number {
  return runs.filter((run) => isWorking(run, uploadOf)).length;
}

/** The install a workflow runs through: an active one where there is one, otherwise the first kept. */
function chosenInstall(installs: readonly WorkflowInstall[]): WorkflowInstall | null {
  return installs.find((install) => install.status === 'active') ?? installs[0] ?? null;
}

/** How the runs of some installs stand: how many wait or work, and the newest end or start among them. */
function runsOf(runs: readonly WorkflowRun[], installs: readonly WorkflowInstall[], uploadOf?: UploadOf): Pick<Standing, 'working' | 'lastAt'> {
  const ids = new Set(installs.map((install) => install.id));
  let working = 0;
  let lastAt: string | null = null;
  for (const run of runs) {
    if (run.installId === null || !ids.has(run.installId)) continue;
    if (isWorking(run, uploadOf)) working += 1;
    const at = run.finishedAt ?? run.startedAt;
    if (at !== null && (lastAt === null || Date.parse(at) > Date.parse(lastAt))) lastAt = at;
  }
  return { working, lastAt };
}

/** Set up and working is running; set up is enabled; anything else waits to be set up. */
function stateOf(install: WorkflowInstall | null, working: number): Exclude<WorkflowRowState, 'soon'> {
  if (install?.status !== 'active') return 'setup';
  return working > 0 ? 'running' : 'enabled';
}

/**
 * The list's rows: the workflows open to this organization first, then the locked ones, each group in the
 * catalogue's order, then the installs the catalogue does not know. A workflow is open where the page says it
 * works, and stays open while an install of it is kept: its past runs and what they made are still there.
 */
export function workflowRows({ installs, runs, available, uploadOf }: WorkflowListInput): WorkflowRow[] {
  const kept = installs.filter((install) => install.status !== 'removed');
  const open: TemplateRow[] = [];
  const locked: TemplateRow[] = [];

  for (const id of TEMPLATE_ORDER) {
    const mine = kept.filter((install) => install.templateId === id);
    const install = chosenInstall(mine);
    const page = workflowPageOf(id);
    if (page === null || (!available.has(id) && install === null)) {
      locked.push({ kind: 'template', id, install: null, state: 'soon', href: null, working: 0, lastAt: null });
      continue;
    }
    const stood = runsOf(runs, mine, uploadOf);
    open.push({ kind: 'template', id, install, state: stateOf(install, stood.working), href: page, ...stood });
  }

  const strangers: InstallRow[] = kept
    .filter((install) => !isTemplateId(install.templateId))
    .map((install) => {
      const stood = runsOf(runs, [install], uploadOf);
      return { kind: 'install', install, state: stateOf(install, stood.working), href: null, ...stood };
    });

  return [...open, ...locked, ...strangers];
}

/** How many workflows are set up, working or not: the list's first figure. */
export function enabledCount(rows: readonly WorkflowRow[]): number {
  return rows.filter((row) => row.state === 'enabled' || row.state === 'running').length;
}

export type WorkflowFilter = 'all' | 'enabled' | 'running';
export type WorkflowQuery = { readonly filter: WorkflowFilter; readonly text: string };

/**
 * The rows a filter and a search leave: every row, the ones set up, or the ones working now; and of those, the
 * ones whose name, as it is read, holds what was typed, whatever its capitals and the spaces around it.
 */
export function shownRows(rows: readonly WorkflowRow[], { filter, text }: WorkflowQuery, nameOf: (row: WorkflowRow) => string): WorkflowRow[] {
  const wanted = text.trim().toLocaleLowerCase();
  return rows.filter((row) => {
    if (filter === 'enabled' && row.state !== 'enabled' && row.state !== 'running') return false;
    if (filter === 'running' && row.state !== 'running') return false;
    return wanted === '' || nameOf(row).toLocaleLowerCase().includes(wanted);
  });
}

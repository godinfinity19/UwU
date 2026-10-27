import type { StoredEngineError } from '@/lib/engines/errors';
import { ENGINE_ORDER, ENGINE_REGISTRY, type BuildState, type EngineEntry, type EngineId } from '@/lib/engines/registry';
import type { MessageKey, Params } from '@/lib/messages';
import type {
  EngineConnection,
  ManagedServer,
  RunStatus,
  WorkflowInstall,
  WorkflowRun,
  WorkspaceData,
} from '@/lib/workspace/types';

/**
 * ── Product rules, as pure functions ────────────────────────────────────────
 *
 * Everything a page shows that is not a raw row is computed here, from the
 * snapshot and an explicit `now`. No I/O, no React, no `Date.now()` — the same
 * input always derives the same view, which is what makes these rules testable
 * and what keeps the server markup and the first client paint identical.
 *
 * Alerts come out as message KEYS with params, never sentences: a rule that
 * formats a language is a rule that can only speak that language (ADR-057).
 */

export const RECENT_FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * What the overview says about a failing connection: the cause its last test
 * found, in a few words, so "not responding" is never said about an engine that
 * answered and refused the key. The full sentence is on the connection's card.
 */
const CONNECTION_ALERT: Record<StoredEngineError['kind'], MessageKey> = {
  unreachable: 'alert.engine.unreachable',
  // never asked: its address stopped passing the network check, so "not responding" would be a guess
  refused: 'alert.engine.failed',
  unauthorized: 'alert.engine.keyRefused',
  forbidden: 'alert.engine.requestRefused',
  elsewhere: 'alert.engine.elsewhere',
  rejected: 'alert.engine.failed',
  malformed: 'alert.engine.failed',
  unsupported: 'alert.engine.failed',
  text: 'alert.engine.failed',
};
const RECENT_RUNS = 12;

export type EngineView = {
  readonly entry: EngineEntry;
  readonly state: BuildState;
  readonly connections: EngineConnection[];
  readonly connectedCount: number;
  readonly errorCount: number;
};

export type SetupStepId = 'engine' | 'workflow' | 'run';
export type SetupStep = { readonly id: SetupStepId; readonly done: boolean; readonly href: string };

export type Alert = {
  readonly id: string;
  readonly tone: 'info' | 'warn' | 'bad';
  readonly key: MessageKey;
  readonly params?: Params;
  readonly href?: string;
};

export type RunCounts = Record<RunStatus, number>;

export type WorkspaceView = {
  readonly data: WorkspaceData;
  readonly engines: EngineView[];
  readonly connected: EngineConnection[];
  readonly erroring: EngineConnection[];
  readonly installs: { readonly all: WorkflowInstall[]; readonly active: WorkflowInstall[]; readonly failing: WorkflowInstall[] };
  readonly runs: {
    readonly recent: WorkflowRun[];
    readonly running: WorkflowRun[];
    readonly failedRecently: WorkflowRun[];
    readonly counts: RunCounts;
    readonly lastAt: string | null;
    /** succeeded ÷ finished, over the snapshot; null until one run finished */
    readonly successRate: number | null;
  };
  readonly servers: { readonly all: ManagedServer[]; readonly ready: number; readonly pending: number };
  readonly setup: { readonly steps: SetupStep[]; readonly firstRun: boolean; readonly doneCount: number };
  readonly alerts: Alert[];
  /** nav badges, keyed by href — a count only where the number is actionable */
  readonly counts: Partial<Record<string, number>>;
};

const EMPTY_COUNTS: RunCounts = { queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 };

function byEngine(connections: EngineConnection[]): Record<EngineId, EngineConnection[]> {
  const out: Record<EngineId, EngineConnection[]> = { n8n: [], make: [], zapier: [], albato: [] };
  for (const c of connections) out[c.engine].push(c);
  return out;
}

function timeOf(iso: string | null): number {
  if (!iso) return Number.NaN;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.NaN : t;
}

function isRecentFailure(run: WorkflowRun, now: Date): boolean {
  if (run.status !== 'failed') return false;
  const at = timeOf(run.finishedAt ?? run.startedAt);
  return !Number.isNaN(at) && now.getTime() - at <= RECENT_FAILURE_WINDOW_MS;
}

function latest(runs: WorkflowRun[]): string | null {
  let best: string | null = null;
  for (const r of runs) {
    const candidate = r.finishedAt ?? r.startedAt;
    if (candidate && (best === null || timeOf(candidate) > timeOf(best))) best = candidate;
  }
  return best;
}

export function deriveWorkspace(data: WorkspaceData, now: Date): WorkspaceView {
  const grouped = byEngine(data.connections);
  const engines: EngineView[] = ENGINE_ORDER.map((id) => {
    const connections = grouped[id];
    return {
      entry: ENGINE_REGISTRY[id],
      state: ENGINE_REGISTRY[id].state,
      connections,
      connectedCount: connections.filter((c) => c.status === 'connected').length,
      errorCount: connections.filter((c) => c.status === 'error').length,
    };
  });

  const connected = data.connections.filter((c) => c.status === 'connected');
  const erroring = data.connections.filter((c) => c.status === 'error');

  const activeInstalls = data.installs.filter((i) => i.status === 'active');
  const failingInstalls = data.installs.filter((i) => i.status === 'error');

  const counts: RunCounts = { ...EMPTY_COUNTS };
  for (const r of data.runs) counts[r.status] += 1;
  const finished = counts.succeeded + counts.failed;

  const steps: SetupStep[] = [
    { id: 'engine', done: connected.length > 0, href: '/engines' },
    { id: 'workflow', done: activeInstalls.length > 0, href: '/workflows' },
    { id: 'run', done: data.runs.length > 0, href: '/runs' },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  const alerts: Alert[] = [];
  for (const c of erroring) {
    alerts.push({
      id: `conn:${c.id}`,
      tone: 'bad',
      key: c.lastError ? CONNECTION_ALERT[c.lastError.kind] : 'alert.engine.failed',
      params: { label: c.label || ENGINE_REGISTRY[c.engine].name },
      href: '/engines',
    });
  }
  for (const i of failingInstalls) {
    alerts.push({ id: `install:${i.id}`, tone: 'bad', key: 'alert.installError', params: { id: i.templateId }, href: '/workflows' });
  }
  const failedRecently = data.runs.filter((r) => isRecentFailure(r, now));
  if (failedRecently.length > 0) {
    alerts.push({ id: 'runs:failed', tone: 'warn', key: 'alert.runsFailed', params: { n: failedRecently.length }, href: '/runs' });
  }
  const pendingServers = data.servers.filter((s) => s.status === 'requested' || s.status === 'provisioning').length;
  if (pendingServers > 0) {
    alerts.push({ id: 'servers:pending', tone: 'info', key: 'alert.serverPending', params: { n: pendingServers }, href: '/servers' });
  }

  return {
    data,
    engines,
    connected,
    erroring,
    installs: { all: data.installs, active: activeInstalls, failing: failingInstalls },
    runs: {
      recent: data.runs.slice(0, RECENT_RUNS),
      running: data.runs.filter((r) => r.status === 'running' || r.status === 'queued'),
      failedRecently,
      counts,
      lastAt: latest(data.runs),
      successRate: finished === 0 ? null : counts.succeeded / finished,
    },
    servers: {
      all: data.servers,
      ready: data.servers.filter((s) => s.status === 'ready').length,
      pending: pendingServers,
    },
    setup: { steps, firstRun: doneCount === 0, doneCount },
    alerts,
    counts: {
      '/engines': erroring.length || undefined,
      '/runs': failedRecently.length || undefined,
      '/workflows': failingInstalls.length || undefined,
    },
  };
}

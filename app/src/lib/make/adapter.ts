import { z } from 'zod';

import { requestEngine } from '@/lib/engines/http';
import { MAX_LIST_ITEMS, MAX_WORKFLOW_STEPS } from '@/lib/engines/limits';
import {
  engineFail,
  engineOk,
  type AutomationEnginePort,
  type BaseUrlRefusal,
  type BaseUrlVerdict,
  type EngineCredentials,
  type EngineResult,
  type EngineRunStatus,
  type EngineRunSummary,
  type EngineWorkflowGraph,
  type EngineWorkflowSummary,
  type ListOptions,
  type ListRunsOptions,
  type WorkflowDefinition,
} from '@/lib/engines/port';

import { blueprintGraph } from './blueprint';
import { isMakeZone, makeZoneUrl, type MakeZone } from './zones';

/**
 * ── Make, through its public REST API (`/api/v2`) ───────────────────────────
 *
 * Implements `AutomationEnginePort` for a customer's own Make account,
 * authenticated with a personal API token (`Authorization: Token …`).
 *
 * A Make account is not one instance: it is organizations, each living in one
 * zone, each holding teams that hold scenarios. A connection is (zone, token);
 * the adapter works across every organization the token sees IN THAT ZONE. A
 * token whose organizations all live elsewhere answers `elsewhere`, naming the
 * zones, instead of a misleading "0 workflows found".
 *
 * Least privilege: what the product does today — test a connection, sync runs —
 * needs `organizations:read` and `scenarios:read`. Installing, switching and
 * removing scenarios need `scenarios:write`. Nothing here needs `scenarios:run`.
 *
 * What it deliberately does NOT do:
 *   · send the token anywhere but a Make zone. The zone is checked again on
 *     every call, not only when the connection is saved, so a row that predates
 *     the check — or was edited behind our back — still cannot redirect it;
 *   · read execution details. `/scenarios/{id}/logs` is metadata only (status
 *     and timing); `/scenarios/{id}/executions/{id}` can carry outputs and is
 *     never called (ISSUES `SEC-25`);
 *   · keep a scenario's settings. `getWorkflow` reads the blueprint for its
 *     shape; each module's `mapper` and `parameters` and each filter's
 *     conditions are dropped as it is parsed (`blueprint.ts`);
 *   · read every scenario on every sync. Make has no account-wide run list, so
 *     runs are read per scenario — at most `MAX_SCENARIOS_READ` per sync, the
 *     active and most recently edited first (ISSUES `W-21`).
 *
 * Shapes checked against Make's API reference and its official TypeScript SDK
 * (`@makehq/sdk` 1.7.1, MIT) on 2026-10-23 — not yet against a live account
 * (OWNER_TASKS د-١١).
 */

const API_PATH = '/api/v2';
/** Make publishes no maximum for `pg[limit]`; its own docs use 100 as the example. */
const PAGE_LIMIT = 100;
const DEFAULT_RUN_LIMIT = 50;
/** Log reads per sync: bounds the Worker's subrequests and the org's per-minute API budget. */
const MAX_SCENARIOS_READ = 10;
const MAX_ZONES_NAMED = 6;
const NOT_FOUND = 404;
/** Make's own default for a new scenario; it only fires once the scenario is switched on. */
const DEFAULT_SCHEDULING = { type: 'indefinitely', interval: 900 } as const;
/** Stored as the run's one-line note when Make finished a run "successfully, with warnings". */
const WARNING_MARK = 'WARNING';

const idLike = z.union([z.string(), z.number()]).transform((v) => String(v));

const organizationItem = z.object({
  id: idLike,
  zone: z.string().nullish(),
  // Only `installWorkflow` reads teams; a shape surprise there must not fail a connection test.
  teams: z.array(z.object({ id: z.number() })).max(MAX_LIST_ITEMS).catch([]),
});
const organizationsEnvelope = z.object({ organizations: z.array(organizationItem).max(MAX_LIST_ITEMS) });

const scenarioItem = z.object({
  id: idLike,
  name: z.string().default(''),
  isActive: z.boolean().default(false),
  isPaused: z.boolean().default(false),
  lastEdit: z.string().nullish(),
});
const scenariosEnvelope = z.object({ scenarios: z.array(scenarioItem).max(MAX_LIST_ITEMS) });

const logItem = z.object({
  id: idLike,
  timestamp: z.string().nullish(),
  duration: z.number().nullish(),
  status: z.number().nullish(),
  displayStatus: z.string().nullish(),
});
const logsEnvelope = z.object({ scenarioLogs: z.array(logItem).max(MAX_LIST_ITEMS) });

const createdScenario = z.object({ scenario: z.object({ id: idLike }) });

/** The modules stay `unknown` here: `blueprintGraph` reads each one by hand and keeps only its shape. */
const blueprintEnvelope = z.object({
  response: z.object({ blueprint: z.object({ flow: z.array(z.unknown()).max(MAX_WORKFLOW_STEPS) }) }),
});

/** A Make template's `document`: the blueprint, and optionally its schedule. */
const makeDocument = z.object({
  blueprint: z.record(z.string(), z.unknown()),
  scheduling: z.record(z.string(), z.unknown()).optional(),
});

type Organization = z.infer<typeof organizationItem>;
type Scenario = z.infer<typeof scenarioItem>;
type LogRow = z.infer<typeof logItem>;
type MakeDocument = z.infer<typeof makeDocument>;
type ScenarioRef = { readonly id: string; readonly name: string | null };

/** `displayStatus` — the documented, current vocabulary. WAITING is a parked run (sleep or human-in-the-loop). */
const DISPLAY_STATUS = new Map<string, EngineRunStatus>([
  ['RUNNING', 'running'],
  ['WAITING', 'queued'],
  ['SUCCESS', 'succeeded'],
  ['WARNING', 'succeeded'],
  ['ERROR', 'failed'],
]);
/** `status` — 0 pending · 1 success · 2 success with warnings · 3 error (SDK `Execution.status`). */
const STATUS_CODE = new Map<number, EngineRunStatus>([
  [0, 'queued'],
  [1, 'succeeded'],
  [2, 'succeeded'],
  [3, 'failed'],
]);
const TERMINAL: ReadonlySet<EngineRunStatus> = new Set(['succeeded', 'failed', 'cancelled']);

type ZoneVerdict = { ok: true; zone: MakeZone } | { ok: false; reason: BaseUrlRefusal };

/** A Make address — any page of the dashboard will do — reduced to its zone, or refused. */
function parseZone(input: string): ZoneVerdict {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, reason: 'notEngineHost' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'notHttp' };
  if (url.port !== '' || url.username !== '' || url.password !== '') return { ok: false, reason: 'notEngineHost' };
  return isMakeZone(url.hostname) ? { ok: true, zone: url.hostname } : { ok: false, reason: 'notEngineHost' };
}

function resolveBaseUrl(input: string): BaseUrlVerdict {
  const verdict = parseZone(input);
  return verdict.ok ? { ok: true, baseUrl: makeZoneUrl(verdict.zone) } : verdict;
}

/** `eu1.make.com`, `https://EU1.make.com/` → `eu1.make.com`: Make does not publish the `zone` field's format. */
function zoneHost(value: string): string {
  return value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '');
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_RUN_LIMIT;
  return Math.min(PAGE_LIMIT, Math.max(1, Math.floor(limit)));
}

type Call = {
  method?: 'GET' | 'POST' | 'DELETE';
  path: string;
  query?: Readonly<Record<string, string>>;
  body?: unknown;
  /** as `EngineRequest` reads it: a request other than a GET that may be sent again after a network failure */
  idempotent?: boolean;
};

/** One round-trip with the token — only ever to the connection's own zone. */
async function call<T>(creds: EngineCredentials, req: Call, schema: z.ZodType<T>): Promise<EngineResult<T>> {
  const zone = parseZone(creds.baseUrl);
  if (!zone.ok) return engineFail({ kind: 'malformed', detail: 'The stored address is not one of Make’s zones.' });
  const query = req.query ? `?${new URLSearchParams(req.query).toString()}` : '';
  const url = `${makeZoneUrl(zone.zone)}${API_PATH}${req.path}${query}`;
  return requestEngine({ url, method: req.method, headers: { authorization: `Token ${creds.apiKey}` }, body: req.body, idempotent: req.idempotent }, schema);
}

/** The organizations the token sees in the connection's zone — or `elsewhere`, naming the zones it does see. */
async function organizationsHere(creds: EngineCredentials): Promise<EngineResult<Organization[]>> {
  const zone = parseZone(creds.baseUrl);
  if (!zone.ok) return engineFail({ kind: 'malformed', detail: 'The stored address is not one of Make’s zones.' });

  const res = await call(creds, { path: '/organizations', query: { 'pg[limit]': String(PAGE_LIMIT) } }, organizationsEnvelope);
  if (!res.ok) return res;

  // An organization that does not say where it lives is kept: it answered from this zone.
  const here = res.value.organizations.filter((o) => !o.zone || zoneHost(o.zone) === zone.zone);
  if (here.length > 0) return engineOk(here);

  const zones = new Set(res.value.organizations.flatMap((o) => (o.zone ? [zoneHost(o.zone)] : [])));
  return engineFail({ kind: 'elsewhere', zones: [...zones].slice(0, MAX_ZONES_NAMED) });
}

type ScenarioPage = { scenarios: Scenario[]; complete: boolean };

/** One page of scenarios per organization in the zone; `complete` is false when any page came back full. */
async function scenariosHere(creds: EngineCredentials, limit: number): Promise<EngineResult<ScenarioPage>> {
  const orgs = await organizationsHere(creds);
  if (!orgs.ok) return orgs;

  const pages = await Promise.all(
    orgs.value.map((org) =>
      call(creds, { path: '/scenarios', query: { organizationId: org.id, 'pg[limit]': String(limit) } }, scenariosEnvelope),
    ),
  );
  const scenarios: Scenario[] = [];
  let complete = true;
  for (const page of pages) {
    if (!page.ok) return page;
    scenarios.push(...page.value.scenarios);
    if (page.value.scenarios.length >= limit) complete = false;
  }
  return engineOk({ scenarios, complete });
}

/** Active first, then most recently edited — the scenarios whose runs a person is most likely waiting on. */
function pickScenarios(scenarios: readonly Scenario[], max: number): Scenario[] {
  const edited = (s: Scenario): number => Date.parse(s.lastEdit ?? '') || 0;
  return [...scenarios].sort((a, b) => Number(b.isActive) - Number(a.isActive) || edited(b) - edited(a)).slice(0, max);
}

function finishedAt(row: LogRow, status: EngineRunStatus): string | null {
  if (!TERMINAL.has(status) || !row.timestamp || row.duration == null) return null;
  const start = Date.parse(row.timestamp);
  // `timestamp` is when the run started (the SDK's `from`/`to` filter on start time); the end is derived.
  return Number.isFinite(start) ? new Date(start + row.duration).toISOString() : null;
}

/**
 * Log rows → runs. The log also records edits to the scenario; the documented
 * marker of an execution row is `displayStatus`. A response that carries none
 * at all falls back to the numeric `status` instead of dropping every run.
 */
function toRuns(rows: readonly LogRow[], scenario: ScenarioRef): EngineRunSummary[] {
  const marked = rows.some((row) => row.displayStatus != null);
  return rows.flatMap((row) => {
    const status = marked ? DISPLAY_STATUS.get(row.displayStatus ?? '') : STATUS_CODE.get(row.status ?? -1);
    if (!status) return [];
    const warned = marked ? row.displayStatus === 'WARNING' : row.status === 2;
    return [
      {
        id: row.id,
        workflowId: scenario.id,
        workflowName: scenario.name,
        status,
        startedAt: row.timestamp ?? null,
        finishedAt: finishedAt(row, status),
        error: warned ? WARNING_MARK : null,
      },
    ];
  });
}

/** One scenario's newest runs. A scenario deleted since it was listed has none — that is not an error. */
async function runsOf(creds: EngineCredentials, scenario: ScenarioRef, limit: number): Promise<EngineResult<EngineRunSummary[]>> {
  const res = await call(
    creds,
    { path: `/scenarios/${encodeURIComponent(scenario.id)}/logs`, query: { 'pg[limit]': String(limit) } },
    logsEnvelope,
  );
  if (!res.ok) return res.error.kind === 'rejected' && res.error.status === NOT_FOUND ? engineOk([]) : res;
  return engineOk(toRuns(res.value.scenarioLogs, scenario));
}

const newestFirst = (a: EngineRunSummary, b: EngineRunSummary): number =>
  (Date.parse(b.startedAt ?? '') || 0) - (Date.parse(a.startedAt ?? '') || 0);

/** The body `POST /scenarios` takes: blueprint and schedule as JSON strings, as the API requires. */
function createBody(name: string, doc: MakeDocument, teamId: number): Record<string, unknown> {
  const { scheduling: nested, ...blueprint } = doc.blueprint;
  const nestedScheduling = z.record(z.string(), z.unknown()).safeParse(nested);
  const scheduling = doc.scheduling ?? (nestedScheduling.success ? nestedScheduling.data : DEFAULT_SCHEDULING);
  return { teamId, blueprint: JSON.stringify({ ...blueprint, name }), scheduling: JSON.stringify(scheduling) };
}

function toWorkflowSummary(s: Scenario): EngineWorkflowSummary {
  // A paused scenario (subscription problem) is switched on but not running — it is not "active" to its owner.
  return { id: s.id, name: s.name, active: s.isActive && !s.isPaused, updatedAt: s.lastEdit ?? null };
}

export class MakeEngine implements AutomationEnginePort {
  readonly engine = 'make' as const;

  resolveBaseUrl(input: string): BaseUrlVerdict {
    return resolveBaseUrl(input);
  }

  async probe(creds: EngineCredentials): Promise<EngineResult<{ version: string | null; workflowCount: number | null }>> {
    const res = await scenariosHere(creds, PAGE_LIMIT);
    if (!res.ok) return res;
    // Exact up to one page per organization, `null` beyond it rather than a guess.
    return engineOk({ version: null, workflowCount: res.value.complete ? res.value.scenarios.length : null });
  }

  async listWorkflows(creds: EngineCredentials, opts: ListOptions = {}): Promise<EngineResult<EngineWorkflowSummary[]>> {
    const limit = clampLimit(opts.limit);
    const res = await scenariosHere(creds, limit);
    if (!res.ok) return res;
    return engineOk(res.value.scenarios.slice(0, limit).map(toWorkflowSummary));
  }

  /** The live blueprint — what runs when the scenario is on — never a draft someone is still editing. */
  async getWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<EngineWorkflowGraph>> {
    const res = await call(
      creds,
      { path: `/scenarios/${encodeURIComponent(workflowId)}/blueprint`, query: { draft: 'false' } },
      blueprintEnvelope,
    );
    return res.ok ? engineOk(blueprintGraph(res.value.response.blueprint.flow)) : res;
  }

  async listRuns(creds: EngineCredentials, opts: ListRunsOptions = {}): Promise<EngineResult<EngineRunSummary[]>> {
    const limit = clampLimit(opts.limit);
    const listed = await scenariosHere(creds, PAGE_LIMIT);
    if (!listed.ok) return listed;

    const all = listed.value.scenarios;
    const targets: ScenarioRef[] = opts.workflowId
      ? [{ id: opts.workflowId, name: all.find((s) => s.id === opts.workflowId)?.name || null }]
      : pickScenarios(all, MAX_SCENARIOS_READ).map((s) => ({ id: s.id, name: s.name || null }));

    const pages = await Promise.all(targets.map((target) => runsOf(creds, target, limit)));
    const runs: EngineRunSummary[] = [];
    for (const page of pages) {
      if (!page.ok) return page;
      runs.push(...page.value);
    }
    return engineOk(runs.sort(newestFirst).slice(0, limit));
  }

  /** Make keeps a run inside its scenario's log, which the run's id alone does not name: not built (ISSUES `W-267`). */
  async findRun(): Promise<EngineResult<EngineRunSummary | null>> {
    return engineFail({ kind: 'unsupported', feature: 'finding one run' });
  }

  /** Make's logs are read a scenario at a time, and none of our servers runs Make: it is not asked for an answer it was never tried for. */
  async isIdle(): Promise<EngineResult<boolean>> {
    return engineFail({ kind: 'unsupported', feature: 'saying whether a run is under way' });
  }

  async installWorkflow(creds: EngineCredentials, def: WorkflowDefinition): Promise<EngineResult<{ workflowId: string }>> {
    const doc = makeDocument.safeParse(def.document);
    if (!doc.success) return engineFail({ kind: 'malformed', detail: 'A Make workflow definition needs a blueprint object.' });

    const orgs = await organizationsHere(creds);
    if (!orgs.ok) return orgs;
    // Choosing among several teams is a question for the person, not a guess for the adapter.
    const teams = orgs.value.flatMap((org) => org.teams);
    const team = teams.length === 1 ? teams[0] : undefined;
    if (!team) return engineFail({ kind: 'unsupported', feature: 'choosing a Make team' });

    const res = await call(creds, { method: 'POST', path: '/scenarios', body: createBody(def.name, doc.data, team.id) }, createdScenario);
    return res.ok ? engineOk({ workflowId: res.value.scenario.id }) : res;
  }

  async setWorkflowActive(creds: EngineCredentials, workflowId: string, active: boolean): Promise<EngineResult<void>> {
    const verb = active ? 'start' : 'stop';
    const res = await call(creds, { method: 'POST', path: `/scenarios/${encodeURIComponent(workflowId)}/${verb}`, idempotent: true }, z.unknown());
    return res.ok ? engineOk(undefined) : res;
  }

  async removeWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<void>> {
    const res = await call(creds, { method: 'DELETE', path: `/scenarios/${encodeURIComponent(workflowId)}`, idempotent: true }, z.unknown());
    return res.ok ? engineOk(undefined) : res;
  }
}

export const makeEngine: AutomationEnginePort = new MakeEngine();

/** Exposed for tests: zone parsing and the run mapping are where the judgement in this file lives. */
export const _internal = { resolveBaseUrl, zoneHost, clampLimit, pickScenarios, toRuns, createBody } satisfies Record<string, unknown>;

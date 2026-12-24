import { z } from 'zod';

import { decodeEngineError } from '@/lib/engines/error-codec';
import { progressViewOf } from '@/lib/progress/model';
import { readRunProgress } from '@/lib/progress/schema';
import { readHooksRequest } from '@/lib/templates/content-repost/hooks';
import { readRunRequest } from '@/lib/templates/content-repost/request';
import { sampleOf } from '@/lib/templates/content-repost/sample';
import {
  engineConnectionSchema,
  managedServerSchema,
  workflowInstallSchema,
  workflowRunSchema,
  type EngineConnection,
  type ManagedServer,
  type WorkflowInstall,
  type WorkflowRun,
} from '@/lib/workspace/types';

/**
 * Column → field mapping, one function per table.
 *
 * Each mapper takes `unknown` on purpose: PostgREST rows are typed by our own
 * hand-written `types/db.ts`, which is a promise about the schema, not a check
 * of it. Parsing here is what makes a column renamed in SQL show up as a
 * dropped row (counted and reported) instead of `undefined` in a card.
 */

const connectionRow = z.object({
  id: z.string(),
  org_id: z.string(),
  engine: z.string(),
  label: z.string().nullable(),
  base_url: z.string(),
  status: z.string(),
  last_tested_at: z.string().nullable(),
  last_error: z.string().nullable(),
  workflow_count: z.number().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

/** What the loader asks of a connection: what the mapper reads and no more, so a sealed key never leaves the database for a page. */
export const CONNECTION_COLUMNS = Object.keys(connectionRow.shape).join(',');

const installRow = z.object({
  id: z.string(),
  org_id: z.string(),
  connection_id: z.string(),
  template_id: z.string(),
  template_version: z.number(),
  engine_workflow_id: z.string().nullable(),
  status: z.string(),
  last_error: z.string().nullable(),
  installed_at: z.string(),
  updated_at: z.string(),
  /** only its sample is read, and an install read without the column has none */
  config: z.unknown().optional(),
});

const runRow = z.object({
  id: z.string(),
  org_id: z.string(),
  connection_id: z.string(),
  install_id: z.string().nullable(),
  engine_run_id: z.string(),
  engine_workflow_id: z.string(),
  workflow_name: z.string().nullable(),
  status: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  error: z.string().nullable(),
  synced_at: z.string(),
  /** absent on a database that has not run 0019 yet: read as no progress (zod 4 refuses a missing key unless it is optional) */
  progress: z.unknown().optional(),
  /** absent on a database that has not run 0021 yet: read as no request */
  request: z.unknown().optional(),
});

const serverRow = z.object({
  id: z.string(),
  org_id: z.string(),
  provider: z.string(),
  region: z.string().nullable(),
  plan: z.string().nullable(),
  status: z.string(),
  hostname: z.string().nullable(),
  connection_id: z.string().nullable(),
  requested_at: z.string(),
  ready_at: z.string().nullable(),
  last_error: z.string().nullable(),
});

export type Mapped<T> = { ok: true; value: T } | { ok: false };

function mapWith<R, T>(rowSchema: z.ZodType<R>, toProduct: (row: R) => unknown, productSchema: z.ZodType<T>) {
  return (raw: unknown): Mapped<T> => {
    const row = rowSchema.safeParse(raw);
    if (!row.success) return { ok: false };
    const product = productSchema.safeParse(toProduct(row.data));
    return product.success ? { ok: true, value: product.data } : { ok: false };
  };
}

export const mapConnection = mapWith(
  connectionRow,
  (r) => ({
    id: r.id,
    orgId: r.org_id,
    engine: r.engine,
    label: r.label ?? '',
    baseUrl: r.base_url,
    status: r.status,
    lastTestedAt: r.last_tested_at,
    lastError: r.last_error === null ? null : decodeEngineError(r.last_error),
    workflowCount: r.workflow_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }),
  engineConnectionSchema satisfies z.ZodType<EngineConnection>,
);

export const mapInstall = mapWith(
  installRow,
  (r) => {
    // a sample that cannot be read never costs the page its install: the install is then one without a sample
    const sample = sampleOf(r.config);
    return {
      id: r.id,
      orgId: r.org_id,
      connectionId: r.connection_id,
      templateId: r.template_id,
      templateVersion: r.template_version,
      engineWorkflowId: r.engine_workflow_id,
      status: r.status,
      lastError: r.last_error,
      installedAt: r.installed_at,
      updatedAt: r.updated_at,
      ...(sample ? { sample } : {}),
    };
  },
  workflowInstallSchema satisfies z.ZodType<WorkflowInstall>,
);

export const mapRun = mapWith(
  runRow,
  (r) => ({
    id: r.id,
    orgId: r.org_id,
    connectionId: r.connection_id,
    installId: r.install_id,
    engineRunId: r.engine_run_id,
    engineWorkflowId: r.engine_workflow_id,
    workflowName: r.workflow_name,
    status: r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    error: r.error,
    syncedAt: r.synced_at,
    // a progress that cannot be read never costs the page its run; one no page draws is not sent (every dashboard
    // page carries every loaded run)
    progress: progressViewOf(r.status) ? readRunProgress(r.progress) : null,
    // a request that cannot be read never costs the page its run: the run is then named by when it was sent
    request: readRunRequest(r.request),
    // a burn of a stories run's hook lines says which run it burns: it is that run's, never a video of its own
    hooksOf: readHooksRequest(r.request)?.hooksOf ?? null,
  }),
  workflowRunSchema satisfies z.ZodType<WorkflowRun>,
);

export const mapServer = mapWith(
  serverRow,
  (r) => ({
    id: r.id,
    orgId: r.org_id,
    provider: r.provider,
    region: r.region,
    plan: r.plan,
    status: r.status,
    hostname: r.hostname,
    connectionId: r.connection_id,
    requestedAt: r.requested_at,
    readyAt: r.ready_at,
    lastError: r.last_error,
  }),
  managedServerSchema satisfies z.ZodType<ManagedServer>,
);

/** Map a list, keeping the good rows and counting the rest. */
export function mapAll<T>(rows: unknown[], mapper: (raw: unknown) => Mapped<T>): { items: T[]; dropped: number } {
  const items: T[] = [];
  let dropped = 0;
  for (const raw of rows) {
    const m = mapper(raw);
    if (m.ok) items.push(m.value);
    else dropped += 1;
  }
  return { items, dropped };
}

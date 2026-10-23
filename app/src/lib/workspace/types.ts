import { z } from 'zod';

import { ENGINE_ORDER } from '@/lib/engines/registry';
import { storedEngineErrorSchema } from '@/lib/engines/error-codec';
import { ENGINE_RUN_STATUSES } from '@/lib/engines/port';

/**
 * ── The workspace vocabulary ────────────────────────────────────────────────
 *
 * What a customer's workspace is made of, as the product sees it (ADR-054,
 * ADR-056): engine connections, workflow installs, runs, and managed servers.
 * Every row that reaches a page passes through one of these schemas first —
 * the loader parses, the view derives, the page renders. No component ever
 * holds a raw database row.
 *
 * Names are the product's (camelCase); the column names live in `map.ts`.
 */

const iso = z.string().datetime({ offset: true });
const isoOrNull = iso.nullable();

export const engineIdSchema = z.enum(ENGINE_ORDER);

export const CONNECTION_STATUSES = ['untested', 'connected', 'error'] as const;
export const connectionStatusSchema = z.enum(CONNECTION_STATUSES);
export type ConnectionStatus = z.infer<typeof connectionStatusSchema>;

export const engineConnectionSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  engine: engineIdSchema,
  /** the customer's own name for the instance — "Shop server", "Cloud account" */
  label: z.string(),
  baseUrl: z.string().url(),
  status: connectionStatusSchema,
  lastTestedAt: isoOrNull,
  /** what the last test reported — worded when rendered, in the reader's language (`lib/engines/errors.ts`) */
  lastError: storedEngineErrorSchema.nullable(),
  /** reported, never the secret itself */
  hasWebhookSecret: z.boolean(),
  workflowCount: z.number().int().nonnegative().nullable(),
  createdAt: iso,
  updatedAt: iso,
});
export type EngineConnection = z.infer<typeof engineConnectionSchema>;

export const INSTALL_STATUSES = ['installing', 'active', 'inactive', 'error', 'removed'] as const;
export const installStatusSchema = z.enum(INSTALL_STATUSES);
export type InstallStatus = z.infer<typeof installStatusSchema>;

export const workflowInstallSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  connectionId: z.string().uuid(),
  templateId: z.string().min(1),
  templateVersion: z.number().int().positive(),
  /** the id the engine gave the installed workflow — null while installing */
  engineWorkflowId: z.string().nullable(),
  status: installStatusSchema,
  lastError: z.string().nullable(),
  installedAt: iso,
  updatedAt: iso,
});
export type WorkflowInstall = z.infer<typeof workflowInstallSchema>;

export const runStatusSchema = z.enum(ENGINE_RUN_STATUSES);
export type RunStatus = z.infer<typeof runStatusSchema>;

export const workflowRunSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  connectionId: z.string().uuid(),
  /** set when the run belongs to a workflow we installed; null for the customer's own */
  installId: z.string().uuid().nullable(),
  engineRunId: z.string().min(1),
  engineWorkflowId: z.string().min(1),
  workflowName: z.string().nullable(),
  status: runStatusSchema,
  startedAt: isoOrNull,
  finishedAt: isoOrNull,
  error: z.string().nullable(),
  syncedAt: iso,
});
export type WorkflowRun = z.infer<typeof workflowRunSchema>;

export const SERVER_STATUSES = ['requested', 'provisioning', 'ready', 'error', 'suspended', 'retired'] as const;
export const serverStatusSchema = z.enum(SERVER_STATUSES);
export type ServerStatus = z.infer<typeof serverStatusSchema>;

export const managedServerSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  provider: z.string(),
  region: z.string().nullable(),
  plan: z.string().nullable(),
  status: serverStatusSchema,
  hostname: z.string().nullable(),
  connectionId: z.string().uuid().nullable(),
  requestedAt: iso,
  readyAt: isoOrNull,
  lastError: z.string().nullable(),
});
export type ManagedServer = z.infer<typeof managedServerSchema>;

export const workspaceDataSchema = z.object({
  connections: z.array(engineConnectionSchema),
  installs: z.array(workflowInstallSchema),
  runs: z.array(workflowRunSchema),
  servers: z.array(managedServerSchema),
  memberCount: z.number().int().nonnegative(),
});
export type WorkspaceData = z.infer<typeof workspaceDataSchema>;

export const EMPTY_WORKSPACE: WorkspaceData = {
  connections: [],
  installs: [],
  runs: [],
  servers: [],
  memberCount: 1,
};

/** The tables the loader reads, in the order it reads them. */
export const WORKSPACE_TABLES = ['engine_connections', 'workflow_installs', 'workflow_runs', 'managed_servers'] as const;
export type WorkspaceTable = (typeof WORKSPACE_TABLES)[number];

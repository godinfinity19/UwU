'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, saveFailed, succeed, type ActionResult, type ActionState, type Failure } from '@/lib/action-result';
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import {
  baseUrlRefusalKey,
  engineFor,
  engineErrorKey,
  isEngineId,
  isEngineWorkflowId,
  type AutomationEnginePort,
  type EngineCredentials,
  type EngineError,
  type EngineProbe,
  type EngineResult,
  type EngineWorkflowSummary,
} from '@/lib/engines';
import { ENGINE_ORDER, ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';
import { assertPublicHttpUrl } from '@/lib/net/safe-url';
import { getActiveOrg } from '@/lib/org/active';
import { can, type Capability } from '@/lib/org/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import { oneLine } from '@/lib/text';
import type { Database, EngineConnectionRow } from '@/types/db';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * ── Engine connections ───────────────────────────────────────────────────────
 *
 * Every action here re-derives the org from the cookie against the caller's
 * membership (`getActiveOrg`), checks the capability on the server, scopes
 * every query by `org_id`, and vets a user-supplied URL before the server is
 * ever pointed at it (`assertPublicHttpUrl`). Hiding a button hides nothing
 * (ISSUES §3 — a Server Action is a public HTTP endpoint).
 *
 * Reads go through the person's own client (row-level security). WRITES go
 * through the service role, after the capability check, because since
 * migration 0018 no client role may write these tables: an admin who could
 * `update engine_connections set base_url = …` through PostgREST could aim the
 * owner's stored key at a host of their choosing (ISSUES `SEC-41`). The
 * service-role client is created in each function that writes with it, so the
 * Semgrep tenancy rule sees every one of those queries (`ME-20`).
 *
 * Secrets: the API key is encrypted the moment it is validated and decrypted
 * only inside the action that needs it, for the duration of one engine call.
 * A stored key is never sent to a host other than the one it was saved for —
 * that is why a URL change always requires the key to be typed again.
 *
 * Addresses: the adapter decides where its engine lives (`resolveBaseUrl` —
 * any http(s) host for n8n, one of six zones for Make) and the result is what
 * gets stored, so a Make dashboard URL pasted whole is saved as its zone.
 */

const WEBHOOK_SECRET_BYTES = 24;
const RUN_SYNC_LIMIT = 50;
const WORKFLOW_LIST_LIMIT = 50;

const connectSchema = z.object({
  engine: z.enum(ENGINE_ORDER),
  label: z.string().trim().max(80),
  baseUrl: z
    .string()
    .trim()
    .max(300)
    .transform((s) => s.replace(/\/+$/, ''))
    .pipe(z.string().url()),
  apiKey: z.string().trim().min(1).max(4000),
});

const idSchema = z.string().uuid();

type Session = { supabase: SupabaseClient<Database>; orgId: string; userId: string };

/** The caller in their active org — holding `capability` when one is named; any member otherwise. */
async function session(capability?: Capability): Promise<Session | Failure> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('err.signIn');
  try {
    const { orgId, role } = await getActiveOrg(supabase);
    if (capability && !can(role, capability)) return fail('err.forbidden');
    return { supabase, orgId, userId: user.id };
  } catch {
    return fail('err.signIn');
  }
}

function isSession(value: Session | Failure): value is Session {
  return 'supabase' in value;
}

type Reached = { row: EngineConnectionRow; adapter: AutomationEnginePort; creds: EngineCredentials };

/**
 * A stored connection of this org, its adapter, and its credentials — or why it
 * cannot be used. The host is re-vetted, not trusted: a row may predate the
 * destination check. The key is decrypted here, for the one call that follows.
 */
async function reachConnection(s: Session, connectionId: unknown): Promise<Reached | Failure> {
  const id = idSchema.safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const row = await loadConnection(s, id.data);
  if (!row) return fail('err.notFound');
  if (!isEngineId(row.engine)) return fail('err.invalid');
  const adapter = engineFor(row.engine);
  if (!adapter) return fail('engine.err.unsupported', { feature: row.engine });

  const target = await assertPublicHttpUrl(row.base_url);
  if (!target.ok) return fail('engine.form.badHost', { detail: target.reason });

  return { row, adapter, creds: { baseUrl: row.base_url, apiKey: decryptSecret(row.api_key_ciphertext) } };
}

function isReached(value: Reached | Failure): value is Reached {
  return 'adapter' in value;
}

function engineFailure(error: EngineError): Failure {
  switch (error.kind) {
    case 'rejected':
      return fail(engineErrorKey(error), { status: error.status, detail: error.detail });
    case 'unreachable':
    case 'malformed':
      return fail(engineErrorKey(error), { detail: error.detail });
    case 'unsupported':
      return fail(engineErrorKey(error), { feature: error.feature });
    case 'elsewhere':
      return fail(engineErrorKey(error), { zones: error.zones.join(', ') });
    case 'unauthorized':
      return fail(engineErrorKey(error));
  }
}

async function loadConnection(s: Session, id: string): Promise<EngineConnectionRow | null> {
  const { data } = await s.supabase
    .from('engine_connections')
    .select('*')
    .eq('org_id', s.orgId)
    .eq('id', id)
    .maybeSingle();
  return data ?? null;
}

/** What a probe wrote down: the columns a connect and a re-test both set. */
function probeColumns(probe: EngineResult<EngineProbe>, fallbackCount: number | null) {
  return {
    status: probe.ok ? ('connected' as const) : ('error' as const),
    last_tested_at: new Date().toISOString(),
    last_error: probe.ok ? null : oneLine(describe(probe.error)),
    workflow_count: probe.ok ? probe.value.workflowCount : fallbackCount,
  };
}

type NewConnection = {
  engine: EngineId;
  label: string;
  baseUrl: string;
  apiKey: string;
  probe: EngineResult<EngineProbe>;
};

/** The saved connection at this exact address, if any — the unique key is (org, engine, address). */
async function findConnection(s: Session, engine: EngineId, baseUrl: string): Promise<Pick<EngineConnectionRow, 'id' | 'status'> | null> {
  const { data } = await s.supabase
    .from('engine_connections')
    .select('id, status')
    .eq('org_id', s.orgId)
    .eq('engine', engine)
    .eq('base_url', baseUrl)
    .maybeSingle();
  return data ?? null;
}

/**
 * Store a new connection — or, when this address is already saved and FAILING,
 * give that row the new key (ISSUES `BUG-5`): the dialog stays open after a
 * failed test precisely so a typo can be fixed, and "already connected" was the
 * only answer a corrected key used to get. A working connection is never
 * overwritten; the `status = 'error'` guard holds even against a concurrent re-test.
 */
async function saveConnection(s: Session, c: NewConnection, failingId: string | null): Promise<ActionResult | null> {
  const columns = { label: c.label, api_key_ciphertext: encryptSecret(c.apiKey), ...probeColumns(c.probe, null) };
  const db = createSupabaseAdminClient();

  if (failingId) {
    const { error, count } = await db
      .from('engine_connections')
      .update(columns, { count: 'exact' })
      .eq('org_id', s.orgId)
      .eq('id', failingId)
      .eq('status', 'error');
    if (error) return saveFailed(error);
    return count ? null : fail('engine.form.duplicate');
  }

  const { error } = await db.from('engine_connections').insert({
    ...columns,
    org_id: s.orgId,
    engine: c.engine,
    base_url: c.baseUrl,
    webhook_secret_ciphertext: encryptSecret(crypto.randomBytes(WEBHOOK_SECRET_BYTES).toString('base64url')),
    created_by: s.userId,
  });
  if (!error) return null;
  // the unique (org, engine, url) constraint: this host was connected meanwhile
  return error.code === UNIQUE_VIOLATION ? fail('engine.form.duplicate') : saveFailed(error);
}

/** Connect an engine: validate, let the adapter place the address, vet the host, probe it, store the key encrypted. */
export async function connectEngine(_prev: ActionState, formData: FormData): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (!isSession(s)) return s;

  const parsed = connectSchema.safeParse({
    engine: formData.get('engine'),
    label: formData.get('label') ?? '',
    baseUrl: formData.get('base_url') ?? '',
    apiKey: formData.get('api_key') ?? '',
  });
  if (!parsed.success) return fail('engine.form.invalid');

  const { engine, label, apiKey } = parsed.data;
  const name = ENGINE_REGISTRY[engine].name;
  const adapter = engineFor(engine);
  if (!adapter) return fail('engine.err.unsupported', { feature: name });

  const placed = adapter.resolveBaseUrl(parsed.data.baseUrl);
  if (!placed.ok) return fail(baseUrlRefusalKey(placed.reason), { name });
  const baseUrl = placed.baseUrl;

  const target = await assertPublicHttpUrl(baseUrl);
  if (!target.ok) return fail('engine.form.badHost', { detail: target.reason });

  // Refuse before the key is sent anywhere: a working connection to this address already exists.
  const existing = await findConnection(s, engine, baseUrl);
  if (existing && existing.status !== 'error') return fail('engine.form.duplicate');

  const probe = await adapter.probe({ baseUrl, apiKey });
  const saved = await saveConnection(s, { engine, label: label || name, baseUrl, apiKey, probe }, existing?.id ?? null);
  if (saved) return saved;

  revalidatePath('/engines');
  revalidatePath('/overview');
  return probe.ok ? succeed('engine.connected', { n: probe.value.workflowCount ?? 0 }) : engineFailure(probe.error);
}

/** Re-test a stored connection with its stored key. */
export async function testEngineConnection(connectionId: string): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (!isSession(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (!isReached(reached)) return reached;
  const { row, adapter, creds } = reached;

  const probe = await adapter.probe(creds);

  const db = createSupabaseAdminClient();
  await db
    .from('engine_connections')
    .update(probeColumns(probe, row.workflow_count))
    .eq('org_id', s.orgId)
    .eq('id', row.id);

  revalidatePath('/engines');
  revalidatePath('/overview');
  return probe.ok ? succeed('engine.connected', { n: probe.value.workflowCount ?? 0 }) : engineFailure(probe.error);
}

/** Remove a connection and, through the cascade, its installs and synced runs. */
export async function removeEngineConnection(connectionId: string): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (!isSession(s)) return s;

  const id = idSchema.safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const db = createSupabaseAdminClient();
  const { error, count } = await db
    .from('engine_connections')
    .delete({ count: 'exact' })
    .eq('org_id', s.orgId)
    .eq('id', id.data);
  if (error) return saveFailed(error);
  if (!count) return fail('err.notFound');

  revalidatePath('/engines');
  revalidatePath('/runs');
  revalidatePath('/overview');
  return succeed('engine.removed');
}

/**
 * Pull the latest runs from one engine into `workflow_runs`.
 *
 * Idempotent: the unique (connection, engine_run_id) key turns a re-sync into
 * an update, so pressing the button twice cannot double a run. Runs of a
 * workflow we installed are linked to their install by the engine's workflow
 * id; the customer's own workflows sync too, unlinked.
 */
export async function syncEngineRuns(connectionId: string): Promise<ActionResult> {
  const s = await session('runs.sync');
  if (!isSession(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (!isReached(reached)) return reached;
  const { row, adapter, creds } = reached;

  const runs = await adapter.listRuns(creds, { limit: RUN_SYNC_LIMIT });
  if (!runs.ok) return engineFailure(runs.error);

  const { data: installs } = await s.supabase
    .from('workflow_installs')
    .select('id, engine_workflow_id')
    .eq('org_id', s.orgId)
    .eq('connection_id', row.id);
  const installByWorkflow = new Map(
    (installs ?? []).flatMap((i) => (i.engine_workflow_id ? [[i.engine_workflow_id, i.id] as const] : [])),
  );

  const syncedAt = new Date().toISOString();
  const rows = runs.value.map((r) => ({
    org_id: s.orgId,
    connection_id: row.id,
    install_id: installByWorkflow.get(r.workflowId) ?? null,
    engine_run_id: r.id,
    engine_workflow_id: r.workflowId,
    workflow_name: r.workflowName,
    status: r.status,
    started_at: r.startedAt,
    finished_at: r.finishedAt,
    error: r.error ? oneLine(r.error) : null,
    synced_at: syncedAt,
  }));

  if (rows.length > 0) {
    const db = createSupabaseAdminClient();
    // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
    const { error } = await db.from('workflow_runs').upsert(rows, { onConflict: 'connection_id,engine_run_id' });
    if (error) return saveFailed(error);
  }

  revalidatePath('/runs');
  revalidatePath('/overview');
  return succeed('runs.synced', { n: rows.length });
}

export type EngineWorkflowsAnswer =
  | { readonly ok: true; readonly workflows: readonly EngineWorkflowSummary[]; readonly readAt: string }
  | Failure;

/**
 * The engine's own workflows — read live with the stored key and never stored,
 * so what the page shows is what the engine said at `readAt`. Any member may
 * look: a viewer "reads everything" (`lib/org/types.ts`), and this is a read.
 */
export async function listEngineWorkflows(connectionId: string): Promise<EngineWorkflowsAnswer> {
  const s = await session();
  if (!isSession(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (!isReached(reached)) return reached;

  const res = await reached.adapter.listWorkflows(reached.creds, { limit: WORKFLOW_LIST_LIMIT });
  if (!res.ok) return engineFailure(res.error);
  return { ok: true, workflows: res.value, readAt: new Date().toISOString() };
}

/**
 * Switch one of the engine's own workflows on or off. The engine does it; this
 * only asks, and answers with what the engine said. `workflows.manage` — a
 * member may, a viewer may not.
 */
export async function setEngineWorkflowActive(connectionId: string, workflowId: string, active: boolean): Promise<ActionResult> {
  const s = await session('workflows.manage');
  if (!isSession(s)) return s;

  if (!isEngineWorkflowId(workflowId) || typeof active !== 'boolean') return fail('err.invalid');

  const reached = await reachConnection(s, connectionId);
  if (!isReached(reached)) return reached;

  const res = await reached.adapter.setWorkflowActive(reached.creds, workflowId, active);
  if (!res.ok) return engineFailure(res.error);
  return succeed(active ? 'wf.engine.activated' : 'wf.engine.deactivated');
}

function describe(error: EngineError): string {
  switch (error.kind) {
    case 'unreachable':
      return `unreachable: ${error.detail}`;
    case 'unauthorized':
      return 'unauthorized';
    case 'rejected':
      return `rejected (${error.status}): ${error.detail}`;
    case 'malformed':
      return `malformed: ${error.detail}`;
    case 'unsupported':
      return `unsupported: ${error.feature}`;
    case 'elsewhere':
      return error.zones.length > 0 ? `elsewhere: ${error.zones.join(', ')}` : 'elsewhere: no organization';
  }
}

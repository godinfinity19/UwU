'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, succeed, type ActionResult, type ActionState } from '@/lib/action-result';
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import { engineFor, engineErrorKey, isEngineId, type EngineError } from '@/lib/engines';
import { ENGINE_ORDER, ENGINE_REGISTRY } from '@/lib/engines/registry';
import { assertPublicHttpUrl } from '@/lib/net/safe-url';
import { getActiveOrg } from '@/lib/org/active';
import { can, type Capability } from '@/lib/org/types';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { Database, EngineConnectionRow } from '@/types/db';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * ── Engine connections ───────────────────────────────────────────────────────
 *
 * Every action here re-derives the org from the cookie against the caller's
 * membership (`getActiveOrg`), checks the capability on the server, scopes
 * every query by `org_id` on top of RLS, and vets a user-supplied URL before
 * the server is ever pointed at it (`assertPublicHttpUrl`). Hiding a button
 * hides nothing (ISSUES §3 — a Server Action is a public HTTP endpoint).
 *
 * Secrets: the API key is encrypted the moment it is validated and decrypted
 * only inside the action that needs it, for the duration of one engine call.
 * A stored key is never sent to a host other than the one it was saved for —
 * that is why a URL change always requires the key to be typed again.
 */

const WEBHOOK_SECRET_BYTES = 24;
const RUN_SYNC_LIMIT = 50;
const ERROR_LINE_LIMIT = 200;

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

async function session(capability: Capability): Promise<Session | ActionResult> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('err.signIn');
  try {
    const { orgId, role } = await getActiveOrg(supabase);
    if (!can(role, capability)) return fail('err.forbidden');
    return { supabase, orgId, userId: user.id };
  } catch {
    return fail('err.signIn');
  }
}

function isSession(value: Session | ActionResult): value is Session {
  return 'supabase' in value;
}

function engineFailure(error: EngineError): ActionResult {
  switch (error.kind) {
    case 'rejected':
      return fail(engineErrorKey(error), { status: error.status, detail: error.detail });
    case 'unreachable':
    case 'malformed':
      return fail(engineErrorKey(error), { detail: error.detail });
    case 'unsupported':
      return fail(engineErrorKey(error), { feature: error.feature });
    case 'unauthorized':
      return fail(engineErrorKey(error));
  }
}

function oneLine(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? '';
  return line.length > ERROR_LINE_LIMIT ? `${line.slice(0, ERROR_LINE_LIMIT)}…` : line;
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

/** Connect an engine instance: validate, vet the host, probe it, store the key encrypted. */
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

  const { engine, label, baseUrl, apiKey } = parsed.data;
  const adapter = engineFor(engine);
  if (!adapter) return fail('engine.err.unsupported', { feature: ENGINE_REGISTRY[engine].name });

  const target = await assertPublicHttpUrl(baseUrl);
  if (!target.ok) return fail('engine.form.badHost', { detail: target.reason });

  const probe = await adapter.probe({ baseUrl, apiKey });
  const now = new Date().toISOString();

  const { error } = await s.supabase.from('engine_connections').insert({
    org_id: s.orgId,
    engine,
    label: label || ENGINE_REGISTRY[engine].name,
    base_url: baseUrl,
    api_key_ciphertext: encryptSecret(apiKey),
    webhook_secret_ciphertext: encryptSecret(crypto.randomBytes(WEBHOOK_SECRET_BYTES).toString('base64url')),
    status: probe.ok ? 'connected' : 'error',
    last_tested_at: now,
    last_error: probe.ok ? null : oneLine(describe(probe.error)),
    workflow_count: probe.ok ? probe.value.workflowCount : null,
    created_by: s.userId,
  });

  if (error) {
    // 23505 = the unique (org, engine, url) constraint: this host is already connected.
    return error.code === '23505' ? fail('engine.form.duplicate') : fail('err.saveFailed', { detail: oneLine(error.message) });
  }

  revalidatePath('/engines');
  revalidatePath('/overview');
  return probe.ok ? succeed('engine.connected', { n: probe.value.workflowCount ?? 0 }) : engineFailure(probe.error);
}

/** Re-test a stored connection with its stored key. */
export async function testEngineConnection(connectionId: string): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (!isSession(s)) return s;

  const id = idSchema.safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const row = await loadConnection(s, id.data);
  if (!row) return fail('err.notFound');
  if (!isEngineId(row.engine)) return fail('err.invalid');
  const adapter = engineFor(row.engine);
  if (!adapter) return fail('engine.err.unsupported', { feature: row.engine });

  // Re-vetted, not trusted: a row may predate the destination check.
  const target = await assertPublicHttpUrl(row.base_url);
  if (!target.ok) return fail('engine.form.badHost', { detail: target.reason });

  const probe = await adapter.probe({ baseUrl: row.base_url, apiKey: decryptSecret(row.api_key_ciphertext) });

  await s.supabase
    .from('engine_connections')
    .update({
      status: probe.ok ? 'connected' : 'error',
      last_tested_at: new Date().toISOString(),
      last_error: probe.ok ? null : oneLine(describe(probe.error)),
      workflow_count: probe.ok ? probe.value.workflowCount : row.workflow_count,
    })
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

  const { error, count } = await s.supabase
    .from('engine_connections')
    .delete({ count: 'exact' })
    .eq('org_id', s.orgId)
    .eq('id', id.data);
  if (error) return fail('err.saveFailed', { detail: oneLine(error.message) });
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

  const id = idSchema.safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const row = await loadConnection(s, id.data);
  if (!row) return fail('err.notFound');
  if (!isEngineId(row.engine)) return fail('err.invalid');
  const adapter = engineFor(row.engine);
  if (!adapter) return fail('engine.err.unsupported', { feature: row.engine });

  const target = await assertPublicHttpUrl(row.base_url);
  if (!target.ok) return fail('engine.form.badHost', { detail: target.reason });

  const runs = await adapter.listRuns(
    { baseUrl: row.base_url, apiKey: decryptSecret(row.api_key_ciphertext) },
    { limit: RUN_SYNC_LIMIT },
  );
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
    const { error } = await s.supabase
      .from('workflow_runs')
      .upsert(rows, { onConflict: 'connection_id,engine_run_id' });
    if (error) return fail('err.saveFailed', { detail: oneLine(error.message) });
  }

  revalidatePath('/runs');
  revalidatePath('/overview');
  return succeed('runs.synced', { n: rows.length });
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
  }
}

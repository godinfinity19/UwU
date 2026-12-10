'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, readFailed, saveFailed, succeed, type ActionResult, type ActionState } from '@/lib/action-result';
import { encryptSecret } from '@/lib/crypto/encryption';
import { baseUrlRefusalKey, engineFor, type EngineProbe, type EngineResult } from '@/lib/engines';
import { probeRecord } from '@/lib/engines/probe-record';
import { ENGINE_ORDER, ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';
import { publishLive } from '@/lib/live/publish';
import { assertPublicHttpUrl, urlRefusalKey } from '@/lib/net/safe-url';
import { letLeavingCoversGo } from '@/lib/publishing/kept-covers';
import { leavingWithConnection } from '@/lib/publishing/leaving';
import type { Leaving } from '@/lib/publishing/leaving-words';
import { unendedOfConnection } from '@/lib/publishing/publications';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import { oneLine } from '@/lib/text';
import type { EngineConnectionRow, WorkflowRunRow } from '@/types/db';

import { engineFailure, locateConnection, paced, reachConnection, session, type Session } from './access';

/**
 * ── Engine connections ───────────────────────────────────────────────────────
 *
 * Connect, re-test, give a new key, remove, and pull runs. Every action starts
 * with `access.ts` — the caller in their org, the capability checked on the
 * server, the connection found in THIS org with its host re-vetted — scopes
 * every query by `org_id`, and vets a user-supplied URL before the server is
 * ever pointed at it (`assertPublicHttpUrl`). The engine's own workflows are
 * `workflow-actions.ts`.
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
  const columns = { label: c.label, api_key_ciphertext: encryptSecret(c.apiKey), ...probeRecord(c.probe, null) };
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
  if (isFailure(s)) return s;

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
  if (!target.ok) return fail(urlRefusalKey(target.reason));

  // Refuse before the key is sent anywhere: a working connection to this address already exists.
  const existing = await findConnection(s, engine, baseUrl);
  if (existing && existing.status !== 'error') return fail('engine.form.duplicate');

  const tooSoon = await paced(s);
  if (tooSoon) return tooSoon;
  const probe = await adapter.probe({ baseUrl, apiKey });
  const saved = await saveConnection(s, { engine, label: label || name, baseUrl, apiKey, probe }, existing?.id ?? null);
  if (saved) return saved;
  await publishLive(s.orgId, 'connections');

  revalidatePath('/engines');
  revalidatePath('/overview');
  return probe.ok ? succeed('engine.connected', { n: probe.value.workflowCount ?? 0 }) : engineFailure(probe.error);
}

/** Re-test a stored connection with its stored key. */
export async function testEngineConnection(connectionId: string): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (isFailure(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;
  const { row, adapter, creds } = reached;

  const probe = await adapter.probe(creds);

  const db = createSupabaseAdminClient();
  await db
    .from('engine_connections')
    .update(probeRecord(probe, row.workflow_count))
    .eq('org_id', s.orgId)
    .eq('id', row.id);
  await publishLive(s.orgId, 'connections');

  revalidatePath('/engines');
  revalidatePath('/overview');
  return probe.ok ? succeed('engine.connected', { n: probe.value.workflowCount ?? 0 }) : engineFailure(probe.error);
}

const replaceKeySchema = z.object({
  connectionId: z.string().uuid(),
  apiKey: z.string().trim().min(1).max(4000),
});

/**
 * Give a stored connection a new key — to rotate one, or to hand a Make
 * connection a token with more scopes — without removing it, which would take
 * its installs and synced runs with it (ISSUES `PRD-12`).
 *
 * The new key goes only to the address the connection is saved for (an address
 * never changes here, so a key never travels to a host it was not given for),
 * and it replaces the old one only if the engine accepts it: a bad paste cannot
 * break a working connection. A failing connection is repaired the same way.
 */
export async function replaceEngineKey(_prev: ActionState, formData: FormData): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (isFailure(s)) return s;

  const parsed = replaceKeySchema.safeParse({ connectionId: formData.get('connection_id'), apiKey: formData.get('api_key') });
  if (!parsed.success) return fail('engine.form.invalid');

  const located = await locateConnection(s, parsed.data.connectionId);
  if (isFailure(located)) return located;
  const { row, adapter } = located;

  const tooSoon = await paced(s);
  if (tooSoon) return tooSoon;
  const probe = await adapter.probe({ baseUrl: row.base_url, apiKey: parsed.data.apiKey });
  if (!probe.ok) return engineFailure(probe.error);

  const db = createSupabaseAdminClient();
  const { error, count } = await db
    .from('engine_connections')
    .update({ api_key_ciphertext: encryptSecret(parsed.data.apiKey), ...probeRecord(probe, row.workflow_count) }, { count: 'exact' })
    .eq('org_id', s.orgId)
    .eq('id', row.id);
  if (error) return saveFailed(error);
  if (!count) return fail('err.notFound');
  await publishLive(s.orgId, 'connections');

  revalidatePath('/engines');
  revalidatePath('/overview');
  return succeed('engine.keyReplaced', { n: probe.value.workflowCount ?? 0 });
}

/**
 * Remove a connection and, through the cascade, its installs, its synced runs and their publications. A cover kept for
 * a publication that had not ended is not a row that could follow: which of them wait is read first, and their covers
 * are let go once the connection is gone (ADR-151).
 */
/**
 * What removing a connection takes with it, for its window to say before anyone presses (W-170): the publications of
 * its runs waiting here, which it cancels, and those a platform holds for later, which still go out. Reads only.
 */
export async function readConnectionLeaving(connectionId: string): Promise<ActionResult<Leaving>> {
  const s = await session('engines.manage');
  if (isFailure(s)) return s;
  const id = z.string().uuid().safeParse(connectionId);
  if (!id.success) return fail('err.invalid');
  const leaving = await leavingWithConnection(s.orgId, id.data);
  return isFailure(leaving) ? leaving : ok(leaving);
}

export async function removeEngineConnection(connectionId: string): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (isFailure(s)) return s;

  const id = z.string().uuid().safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const waiting = await unendedOfConnection(s.orgId, id.data);
  const db = createSupabaseAdminClient();
  const { error, count } = await db
    .from('engine_connections')
    .delete({ count: 'exact' })
    .eq('org_id', s.orgId)
    .eq('id', id.data);
  if (error) return saveFailed(error);
  if (!count) return fail('err.notFound');
  await letLeavingCoversGo(s.orgId, isFailure(waiting) ? null : waiting, `engine connection ${id.data}`);
  await publishLive(s.orgId, 'connections');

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
  if (isFailure(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;
  const { row, adapter, creds } = reached;

  const runs = await adapter.listRuns(creds, { limit: RUN_SYNC_LIMIT });
  if (!runs.ok) return engineFailure(runs.error);

  const { data: installs, error: installsError } = await s.supabase
    .from('workflow_installs')
    .select('id, engine_workflow_id')
    .eq('org_id', s.orgId)
    .eq('connection_id', row.id);
  // a run synced without its install would lose the link it has
  if (installsError) return readFailed('runs sync', 'workflow_installs', installsError);
  const installByWorkflow = new Map(
    (installs ?? []).flatMap((i) => (i.engine_workflow_id ? [[i.engine_workflow_id, i.id] as const] : [])),
  );

  const syncedAt = new Date().toISOString();
  const rows: SyncedRun[] = runs.value.map((r) => ({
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

  // The runs already kept decide what the engine's word may replace (`planSync`). Without them that guard has
  // nothing to stand on, so a read that fails writes nothing; a database that has not run 0019 answers it
  // with 42703 (ISSUES §3).
  const { data: stored, error: storedError } = rows.length
    ? await s.supabase
        .from('workflow_runs')
        .select('engine_run_id, finished_at, progress')
        .eq('org_id', s.orgId)
        .eq('connection_id', row.id)
        .in('engine_run_id', rows.map((r) => r.engine_run_id))
    : { data: [], error: null };
  if (storedError) return readFailed('runs sync', 'workflow_runs', storedError);

  const written = await writeSync(s.orgId, row.id, planSync(rows, stored ?? []));
  // a write that landed changed rows the open pages show: they hear of it even when a later write failed
  if (written.landed) await publishLive(s.orgId, 'runs');
  if (written.landed || !written.failed) {
    revalidatePath('/runs');
    revalidatePath('/overview');
  }
  return written.failed ? saveFailed(written.failed) : succeed('runs.synced', { n: rows.length });
}

/** A run as a sync writes it: the engine's view of it, for this organization and connection. */
type SyncedRun = Omit<WorkflowRunRow, 'id' | 'progress'>;

/** What a sync read of a run it already keeps. */
type StoredRun = Pick<WorkflowRunRow, 'engine_run_id' | 'finished_at' | 'progress'>;

/** The runs a sync writes, by how each is written. */
type SyncPlan = { readonly ended: SyncedRun[]; readonly added: SyncedRun[]; readonly refreshed: SyncedRun[] };

/**
 * What the engine says of a run that has not ended never replaces a run that has ended, or one whose workflow
 * reports for itself (ADR-098). The engine holds such a run as "waiting" while the media service works it, and a
 * sync in that time would take a running or a failed run back to queued. The engine's word that a run has ended
 * is always taken; a run it says has not ended is added when it is new, and refreshed only while nothing settled it.
 */
function planSync(rows: SyncedRun[], stored: readonly StoredRun[]): SyncPlan {
  const kept = new Map(stored.map((run) => [run.engine_run_id, run]));
  const open = rows.filter((r) => !r.finished_at);
  return {
    ended: rows.filter((r) => r.finished_at),
    added: open.filter((r) => !kept.has(r.engine_run_id)),
    refreshed: open.filter((r) => {
      const run = kept.get(r.engine_run_id);
      return run !== undefined && !run.finished_at && !run.progress;
    }),
  };
}

/** What a database answered one of a sync's writes. */
type WriteAnswer = { readonly error: { readonly message: string } | null };

/**
 * What a sync's writes did. `landed` is whether the database accepted any of them; one it accepted may have
 * changed no row (a guard that matched none, a duplicate left alone), which costs the open pages one refresh.
 * `failed` is the first that was refused, or null.
 */
type SyncWrite = { readonly landed: boolean; readonly failed: WriteAnswer['error'] };

/**
 * Write a sync's plan with each guard in the write itself, so a run event that lands between the sync's read and
 * this write wins: a new run is added only if no event stored it first, and a kept one is refreshed only while no
 * event has ended it or reported for it. PostgREST upserts carry no condition, hence one guarded update for each
 * run the engine still holds open. The ended runs go first and the added ones only if those were taken; the
 * refreshes go together after both, so one refused refresh does not stop the others. What was written stays, and
 * `failed` is the first refusal in that order, not in time.
 */
async function writeSync(orgId: string, connectionId: string, plan: SyncPlan): Promise<SyncWrite> {
  const db = createSupabaseAdminClient();
  const onConflict = 'connection_id,engine_run_id';
  const answers: WriteAnswer[] = [];
  const failed = (): WriteAnswer['error'] => answers.find((answer) => answer.error)?.error ?? null;
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
  if (plan.ended.length) answers.push(await db.from('workflow_runs').upsert(plan.ended, { onConflict }));
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
  if (plan.added.length && !failed()) answers.push(await db.from('workflow_runs').upsert(plan.added, { onConflict, ignoreDuplicates: true }));
  if (!failed()) {
    const refreshed = await Promise.all(
      plan.refreshed.map((run) =>
        db
          .from('workflow_runs')
          .update(run)
          .eq('org_id', orgId)
          .eq('connection_id', connectionId)
          .eq('engine_run_id', run.engine_run_id)
          .is('finished_at', null)
          .is('progress', null),
      ),
    );
    answers.push(...refreshed);
  }
  return { landed: answers.some((answer) => !answer.error), failed: failed() };
}

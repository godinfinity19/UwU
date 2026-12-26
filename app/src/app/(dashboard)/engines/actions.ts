'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, readFailed, saveFailed, succeed, type ActionResult, type Failure } from '@/lib/action-result';
import { encryptSecret } from '@/lib/crypto/encryption';
import { baseUrlRefusalKey, engineFor, type EngineProbe, type EngineResult } from '@/lib/engines';
import { probeRecord } from '@/lib/engines/probe-record';
import { removeConnection } from '@/lib/engines/removal';
import { ENGINE_ORDER, ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';
import { publishLive } from '@/lib/live/publish';
import { assertPublicHttpUrl, urlRefusalKey } from '@/lib/net/safe-url';
import { leavingWithConnection } from '@/lib/publishing/leaving';
import type { Leaving } from '@/lib/publishing/leaving-words';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import type { EngineConnectionRow } from '@/types/db';

import { engineFailure, locateConnection, paced, reachConnection } from '@/lib/engines/access';
import { session, type Session } from '@/lib/org/session';
import { syncRuns } from './run-sync';

/**
 * ── Engine connections ───────────────────────────────────────────────────────
 *
 * Connect, re-test, give a new key, remove, and pull runs. Every action starts
 * with `lib/org/session.ts` — the caller in their org, the capability checked
 * on the server — and `lib/engines/access.ts` — the connection found in THIS
 * org with its host re-vetted — scopes every query by `org_id`, and vets a
 * user-supplied URL before the server is ever pointed at it
 * (`assertPublicHttpUrl`). The engine's own workflows are `workflow-actions.ts`.
 *
 * A connection holds a sealed key, so its table answers the server alone, for
 * reading as for writing (ADR-204, ADR-068): the service role, after the
 * capability check. An admin who could `update engine_connections set base_url
 * = …` through PostgREST could aim the owner's stored key at a host of their
 * choosing (ISSUES `SEC-41`). The service-role client is created in each
 * function that queries with it, so the Semgrep tenancy rule sees every one of
 * those queries (`ME-20`).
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
async function findConnection(s: Session, engine: EngineId, baseUrl: string): Promise<Pick<EngineConnectionRow, 'id' | 'status'> | null | Failure> {
  const db = createSupabaseAdminClient();
  const { data, error } = await db
    .from('engine_connections')
    .select('id, status')
    .eq('org_id', s.orgId)
    .eq('engine', engine)
    .eq('base_url', baseUrl)
    .maybeSingle();
  return error ? readFailed('engines', 'engine_connections', error) : data;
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
export async function connectEngine(formData: FormData): Promise<ActionResult> {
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
  if (existing && isFailure(existing)) return existing;
  if (existing && existing.status !== 'error') return fail('engine.form.duplicate');

  const tooSoon = await paced(s);
  if (tooSoon) return tooSoon;
  const probe = await adapter.probe({ baseUrl, apiKey });
  // the host led inside once it was connected to: refused like the check above, with nothing kept
  if (!probe.ok && probe.error.kind === 'refused') return engineFailure(probe.error);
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
  // only over the key that was tried: one replaced meanwhile has a newer answer of its own
  const { error, count } = await db
    .from('engine_connections')
    .update(probeRecord(probe, row.workflow_count), { count: 'exact' })
    .eq('org_id', s.orgId)
    .eq('id', row.id)
    .eq('api_key_ciphertext', row.api_key_ciphertext);
  if (error) return saveFailed(error);
  if (!count) return fail('engine.err.changed');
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
export async function replaceEngineKey(formData: FormData): Promise<ActionResult> {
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

/** Remove a connection, with what the cascade takes and the covers its waiting publications kept (`removeConnection`). */
export async function removeEngineConnection(connectionId: string): Promise<ActionResult> {
  const s = await session('engines.manage');
  if (isFailure(s)) return s;

  const id = z.string().uuid().safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const removed = await removeConnection(s.orgId, id.data);
  if (removed !== true) return removed;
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

  const sync = await syncRuns(s, reached);
  // a write that landed changed rows the open pages show: they hear of it even when a later write failed
  if (sync.landed) await publishLive(s.orgId, 'runs');
  if (sync.landed || !sync.failed) {
    revalidatePath('/runs');
    revalidatePath('/overview');
  }
  return sync.failed ?? succeed('runs.synced', { n: sync.runs });
}

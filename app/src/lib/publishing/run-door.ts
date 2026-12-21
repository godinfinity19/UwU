import 'server-only';

import { fail, readFailed, type Failure } from '@/lib/action-result';
import { decryptSecret } from '@/lib/crypto/encryption';
import { assertPublicHttpUrl, urlRefusalKey } from '@/lib/net/safe-url';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Door } from '@/lib/templates/content-repost/engine';
import { burnsOf } from '@/lib/templates/content-repost/hooks';
import { deriveRunKey } from '@/lib/templates/content-repost/run-key';

/**
 * ── A run's engine, opened with no person present ───────────────────────────
 *
 * The scheduler publishes an Instagram Reel at its time (ADR-117), when nobody is signed in: the run and its
 * connection are read with the service role, scoped by the organisation the publication belongs to, and every
 * check `openDoor` makes for a person is made here too: an n8n engine, a webhook secret to derive the run key from,
 * and the host re-vetted (`assertPublicHttpUrl`), since a row may predate the destination check. The key is
 * decrypted for the one call that follows and kept nowhere.
 */

/** `connectionId`: the engine connection the run is on, whose server a start asks for its lease (ADR-199). */
export type RunDoor = { readonly door: Door; readonly engineRunId: string; readonly connectionId: string };

export async function openRunDoor(orgId: string, runId: string): Promise<RunDoor | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: run, error: runError } = await admin
    .from('workflow_runs')
    .select('connection_id, engine_run_id')
    .eq('org_id', orgId)
    .eq('id', runId)
    .maybeSingle();
  if (runError) return readFailed('publishing', 'workflow_runs', runError);
  if (!run?.connection_id || !run.engine_run_id) return fail('clips.err.notFound');

  const door = await openConnectionDoor(orgId, run.connection_id);
  if ('key' in door) return door;
  return { door, connectionId: run.connection_id, engineRunId: await filesRunOf(orgId, runId, run.connection_id, run.engine_run_id) };
}

/**
 * An engine connection's run door, opened with no person present: an n8n engine of this organisation, a webhook
 * secret to derive the run key from, and its host re-vetted. Full automation starts runs through it (ADR-139).
 */
export async function openConnectionDoor(orgId: string, connectionId: string): Promise<Door | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: connection, error: connectionError } = await admin
    .from('engine_connections')
    .select('engine, base_url, webhook_secret_ciphertext')
    .eq('org_id', orgId)
    .eq('id', connectionId)
    .maybeSingle();
  if (connectionError) return readFailed('publishing', 'engine_connections', connectionError);
  if (!connection) return fail('err.notFound');
  if (connection.engine !== 'n8n') return fail('clips.err.notN8n');
  if (!connection.webhook_secret_ciphertext) return fail('clips.err.reconnect');

  const target = await assertPublicHttpUrl(connection.base_url);
  if (!target.ok) return fail(urlRefusalKey(target.reason));

  const runKey = await deriveRunKey(decryptSecret(connection.webhook_secret_ciphertext));
  return { baseUrl: connection.base_url, runKey };
}

/** The most burns of one run read, as the clips route reads them (`clips-access.ts`). */
const BURNS_READ = 50;

/**
 * The engine's id for the run whose files are published: a run's newest burn of its hook lines that succeeded
 * (ADR-141 #3, ADR-152, `hooks.ts`), or the run itself. A burn that cannot be read publishes the clips as they were
 * made, and the server's log says why. No person is present: full automation hands its clips on through it too.
 */
export async function filesRunOf(orgId: string, runId: string, connectionId: string, own: string): Promise<string> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('workflow_runs')
    .select('status, started_at, request, engine_run_id')
    .eq('org_id', orgId)
    .eq('connection_id', connectionId)
    .eq('request->>hooksOf', runId)
    .limit(BURNS_READ);
  if (error) {
    console.error('[publishing] reading a run’s burns failed:', error.code ?? '', error.message);
    return own;
  }
  return burnsOf(data ?? [], runId).done?.engine_run_id ?? own;
}
